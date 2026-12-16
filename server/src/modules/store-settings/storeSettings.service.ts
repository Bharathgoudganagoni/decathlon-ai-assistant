import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { withTenantTransaction } from '../../db/tenantContext';
import { NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { getStoreOpenStatus, normalizeWeeklyOpeningHours } from './openingHours';

export async function getStoreSettings(storeId: string) {
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    include: {
      storeHoursExceptions: {
        orderBy: { exceptionDate: 'asc' }
      }
    }
  });
  if (!store) {
    throw new NotFoundError('Store not found');
  }

  const currentStatus = getStoreOpenStatus(store, store.storeHoursExceptions);
  return {
    store: {
      id: store.id,
      name: store.name,
      slug: store.slug,
      address: store.address,
      city: store.city,
      timezone: store.timezone,
      openingHours: normalizeWeeklyOpeningHours(store.openingHours),
      isActive: store.isActive
    },
    exceptions: store.storeHoursExceptions,
    currentStatus
  };
}

export async function updateStoreSettings(
  storeId: string,
  userId: string,
  data: {
    name?: string;
    address?: string | null;
    city?: string | null;
    timezone?: string;
    openingHours?: Prisma.InputJsonValue;
  }
) {
  return withTenantTransaction({ storeId, role: 'STORE_MANAGER', userId }, async (tx) => {
    const updated = await tx.store.update({
      where: { id: storeId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
        ...(data.city !== undefined ? { city: data.city } : {}),
        ...(data.timezone !== undefined ? { timezone: data.timezone } : {}),
        ...(data.openingHours !== undefined ? { openingHours: data.openingHours } : {})
      }
    });

    await recordAuditLog(
      {
        storeId,
        userId,
        action: 'STORE_SETTINGS_UPDATED',
        entityType: 'STORE',
        entityId: storeId,
        details: { updatedFields: Object.keys(data) }
      },
      tx
    );

    return updated;
  });
}

export async function upsertStoreHoursException(
  storeId: string,
  userId: string,
  input: {
    exceptionDate: string;
    isClosed: boolean;
    openingHours?: Prisma.InputJsonValue | null;
    reason?: string | null;
  }
) {
  const dateObj = new Date(`${input.exceptionDate}T00:00:00.000Z`);

  return withTenantTransaction({ storeId, role: 'STORE_MANAGER', userId }, async (tx) => {
    const exception = await tx.storeHoursException.upsert({
      where: {
        storeId_exceptionDate: {
          storeId,
          exceptionDate: dateObj
        }
      },
      update: {
        isClosed: input.isClosed,
        openingHours: input.isClosed ? Prisma.JsonNull : (input.openingHours ?? Prisma.JsonNull),
        reason: input.reason ?? null
      },
      create: {
        storeId,
        exceptionDate: dateObj,
        isClosed: input.isClosed,
        openingHours: input.isClosed ? Prisma.JsonNull : (input.openingHours ?? Prisma.JsonNull),
        reason: input.reason ?? null
      }
    });

    await recordAuditLog(
      {
        storeId,
        userId,
        action: 'STORE_HOURS_EXCEPTION_UPSERTED',
        entityType: 'STORE_HOURS_EXCEPTION',
        entityId: exception.id,
        details: { exceptionDate: input.exceptionDate, isClosed: input.isClosed }
      },
      tx
    );

    return exception;
  });
}

export async function deleteStoreHoursException(storeId: string, userId: string, exceptionId: string) {
  return withTenantTransaction({ storeId, role: 'STORE_MANAGER', userId }, async (tx) => {
    const existing = await tx.storeHoursException.findFirst({
      where: { id: exceptionId, storeId }
    });
    if (!existing) {
      throw new NotFoundError('Opening hours exception not found');
    }

    await tx.storeHoursException.delete({
      where: { id: existing.id }
    });

    await recordAuditLog(
      {
        storeId,
        userId,
        action: 'STORE_HOURS_EXCEPTION_DELETED',
        entityType: 'STORE_HOURS_EXCEPTION',
        entityId: existing.id
      },
      tx
    );
  });
}
