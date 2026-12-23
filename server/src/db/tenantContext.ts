import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

export type TenantRole = 'HQ_ADMIN' | 'STORE_MANAGER' | 'PUBLIC_CUSTOMER' | 'SYSTEM';

export interface TenantContext {
  storeId: string | null;
  role: TenantRole;
  userId?: string | null;
  bypassRls?: boolean;
}

/**
 * Runs a Prisma interactive transaction with PostgreSQL session variables set
 * so Row Level Security (RLS) policies reinforce application-level tenant isolation.
 */
export async function withTenantTransaction<T>(
  ctx: TenantContext,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { maxWait?: number; timeout?: number }
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_store_id', ${ctx.storeId ?? ''}, true)`;
      await tx.$executeRaw`SELECT set_config('app.current_role', ${ctx.role}, true)`;
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', ${ctx.bypassRls ? 'true' : 'false'}, true)`;
      return fn(tx);
    },
    options
  );
}
