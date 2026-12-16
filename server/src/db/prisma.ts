import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { env } from '../config/env';

declare global {
  // eslint-disable-next-line no-var
  var __sportassistPrisma: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var __sportassistPool: Pool | undefined;
}

export const prisma =
  global.__sportassistPrisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']
  });

export const pgPool =
  global.__sportassistPool ??
  new Pool({
    connectionString: env.DATABASE_URL,
    max: 15,
    idleTimeoutMillis: 30000
  });

if (env.NODE_ENV !== 'production') {
  global.__sportassistPrisma = prisma;
  global.__sportassistPool = pgPool;
}

export async function disconnectDb() {
  await prisma.$disconnect();
  await pgPool.end();
}
