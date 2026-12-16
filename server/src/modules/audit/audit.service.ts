
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { withTenantTransaction } from '../../db/tenantContext';

export interface AuditLogInput {
  storeId: string;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

async function createAuditLog(
  input: AuditLogInput,
  tx: Prisma.TransactionClient
): Promise<void> {
  await tx.auditLog.create({
    data: {
      storeId: input.storeId,
      userId: input.userId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      details: (input.details ?? undefined) as Prisma.InputJsonValue | undefined
    }
  });
}

export async function recordAuditLog(
  input: AuditLogInput,
  tx?: Prisma.TransactionClient
): Promise<void> {
  if (tx) {
    await createAuditLog(input, tx);
    return;
  }

  await withTenantTransaction(
    {
      storeId: input.storeId,
      role: 'SYSTEM'
    },
    async (tenantTx) => {
      await createAuditLog(input, tenantTx);
    }
  );
}

export async function listAuditLogs(params: {
  storeId: string;
  isHqAdmin: boolean;
  filterStoreId?: string;
  limit?: number;
}) {
  return withTenantTransaction(
    {
      storeId: params.storeId,
      role: params.isHqAdmin ? 'HQ_ADMIN' : 'STORE_MANAGER'
    },
    async (tx) => {
      const where: Prisma.AuditLogWhereInput = params.isHqAdmin
        ? params.filterStoreId
          ? { storeId: params.filterStoreId }
          : {}
        : { storeId: params.storeId };

      return tx.auditLog.findMany({
        where,
        include: {
          store: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, name: true, email: true, role: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(params.limit ?? 100, 250)
      });
    }
  );
}
