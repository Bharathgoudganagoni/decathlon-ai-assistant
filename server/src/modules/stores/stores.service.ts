import { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../db/prisma';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { DEFAULT_WEEKLY_OPENING_HOURS, getStoreOpenStatus } from '../store-settings/openingHours';

export function formatStoreDto(store: {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  city: string | null;
  timezone: string;
  openingHours: unknown;
  isSystemRecord: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: {
    users?: number;
    conversations?: number;
    pendingQuestions?: number;
    knowledgeItems?: number;
  };
}) {
  return {
    id: store.id,
    name: store.name,
    slug: store.slug,
    address: store.address,
    city: store.city,
    timezone: store.timezone,
    openingHours: store.openingHours,
    isSystemRecord: store.isSystemRecord,
    isActive: store.isActive,
    chatUrl: store.isSystemRecord ? null : `${env.FRONTEND_URL}/chat/${store.slug}`,
    chatPath: store.isSystemRecord ? null : `/chat/${store.slug}`,
    createdAt: store.createdAt,
    updatedAt: store.updatedAt,
    ...(store._count ? { counts: store._count } : {})
  };
}

export async function listRetailStores(includeInactive = true) {
  const stores = await prisma.store.findMany({
    where: {
      isSystemRecord: false,
      ...(includeInactive ? {} : { isActive: true })
    },
    include: {
      _count: {
        select: {
          users: true,
          conversations: true,
          pendingQuestions: { where: { status: 'PENDING' } },
          knowledgeItems: true
        }
      }
    },
    orderBy: { createdAt: 'desc' }
  });

  return stores.map(formatStoreDto);
}

export async function getStoreById(storeId: string) {
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    include: {
      storeHoursExceptions: true,
      _count: {
        select: {
          users: true,
          conversations: true,
          pendingQuestions: true,
          knowledgeItems: true
        }
      }
    }
  });
  if (!store) {
    throw new NotFoundError('Store not found');
  }

  return {
    ...formatStoreDto(store),
    openStatus: getStoreOpenStatus(store, store.storeHoursExceptions)
  };
}

export async function createRetailStore(
  hqAdminId: string,
  hqStoreId: string,
  input: {
    name: string;
    slug: string;
    address?: string | null;
    city?: string | null;
    timezone: string;
    openingHours?: Prisma.InputJsonValue;
    isActive?: boolean;
  }
) {
  const existing = await prisma.store.findUnique({ where: { slug: input.slug } });
  if (existing) {
    throw new ConflictError(`Store slug "${input.slug}" is already in use`, 'SLUG_TAKEN');
  }

  const created = await prisma.$transaction(async (tx) => {
    const store = await tx.store.create({
      data: {
        name: input.name,
        slug: input.slug,
        address: input.address ?? null,
        city: input.city ?? null,
        timezone: input.timezone,
        openingHours:
          input.openingHours ?? (DEFAULT_WEEKLY_OPENING_HOURS as unknown as Prisma.InputJsonValue),
        isSystemRecord: false,
        isActive: input.isActive ?? true
      }
    });

    await recordAuditLog(
      {
        storeId: hqStoreId,
        userId: hqAdminId,
        action: 'STORE_CREATED',
        entityType: 'STORE',
        entityId: store.id,
        details: { targetStoreId: store.id, slug: store.slug, name: store.name }
      },
      tx
    );

    return store;
  });

  return formatStoreDto(created);
}

export async function updateRetailStore(
  hqAdminId: string,
  hqStoreId: string,
  targetStoreId: string,
  input: {
    name?: string;
    slug?: string;
    address?: string | null;
    city?: string | null;
    timezone?: string;
    openingHours?: Prisma.InputJsonValue;
    isActive?: boolean;
  }
) {
  const store = await prisma.store.findUnique({ where: { id: targetStoreId } });
  if (!store) {
    throw new NotFoundError('Store not found');
  }
  if (store.isSystemRecord) {
    throw new ForbiddenError('Head Office system record cannot be modified through retail store management');
  }

  if (input.slug && input.slug !== store.slug) {
    const duplicate = await prisma.store.findUnique({ where: { slug: input.slug } });
    if (duplicate) {
      throw new ConflictError(`Store slug "${input.slug}" is already in use`, 'SLUG_TAKEN');
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.store.update({
      where: { id: targetStoreId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.openingHours !== undefined ? { openingHours: input.openingHours } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
      }
    });

    await recordAuditLog(
      {
        storeId: hqStoreId,
        userId: hqAdminId,
        action: 'STORE_UPDATED',
        entityType: 'STORE',
        entityId: targetStoreId,
        details: { targetStoreId, updatedFields: Object.keys(input) }
      },
      tx
    );

    return res;
  });

  return formatStoreDto(updated);
}
