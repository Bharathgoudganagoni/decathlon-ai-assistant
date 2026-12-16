import { prisma } from '../../db/prisma';
import { withTenantTransaction } from '../../db/tenantContext';

export async function findOrCreateStoreCustomer(params: {
  storeId: string;
  name: string;
  email: string;
}) {
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanName = params.name.trim();

  return withTenantTransaction({ storeId: params.storeId, role: 'PUBLIC_CUSTOMER' }, async (tx) => {
    const existing = await tx.customer.findFirst({
      where: {
        storeId: params.storeId,
        email: { equals: normalizedEmail, mode: 'insensitive' }
      }
    });

    if (existing) {
      if (existing.name !== cleanName) {
        return tx.customer.update({
          where: { id: existing.id },
          data: { name: cleanName }
        });
      }
      return existing;
    }

    return tx.customer.create({
      data: {
        storeId: params.storeId,
        name: cleanName,
        email: normalizedEmail
      }
    });
  });
}

export async function listStoreCustomers(storeId: string) {
  return prisma.customer.findMany({
    where: { storeId },
    include: {
      _count: { select: { conversations: true, pendingQuestions: true } }
    },
    orderBy: { updatedAt: 'desc' }
  });
}
