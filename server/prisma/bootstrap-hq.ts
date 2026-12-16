import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { DEFAULT_WEEKLY_OPENING_HOURS } from '../src/modules/store-settings/openingHours';
import { hashPassword } from '../src/utils/password';

const bootstrapInputSchema = z.object({
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL must be explicitly set in process.env'),
  DIRECT_URL: z.string().trim().min(1, 'DIRECT_URL must be explicitly set in process.env'),
  HQ_ADMIN_NAME: z
    .string()
    .trim()
    .min(2, 'HQ_ADMIN_NAME must be at least 2 characters')
    .max(150, 'HQ_ADMIN_NAME must be at most 150 characters'),
  HQ_ADMIN_EMAIL: z
    .string()
    .trim()
    .email('HQ_ADMIN_EMAIL must be a valid email address')
    .max(255)
    .transform((v) => v.toLowerCase()),
  HQ_ADMIN_PASSWORD: z
    .string()
    .min(12, 'HQ_ADMIN_PASSWORD must be at least 12 characters long')
    .max(128, 'HQ_ADMIN_PASSWORD must be at most 128 characters')
});

async function main() {
  const parsed = bootstrapInputSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    HQ_ADMIN_NAME: process.env.HQ_ADMIN_NAME,
    HQ_ADMIN_EMAIL: process.env.HQ_ADMIN_EMAIL,
    HQ_ADMIN_PASSWORD: process.env.HQ_ADMIN_PASSWORD
  });

  if (!parsed.success) {
    const reasons = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    console.error('Bootstrap aborted — invalid or missing environment variables:');
    for (const reason of reasons) {
      console.error(`  - ${reason}`);
    }
    process.exitCode = 1;
    return;
  }

  const { HQ_ADMIN_NAME, HQ_ADMIN_EMAIL, HQ_ADMIN_PASSWORD } = parsed.data;
  const prisma = new PrismaClient();

  try {
    // Hash password outside the DB transaction using Argon2id
    const passwordHash = await hashPassword(HQ_ADMIN_PASSWORD);

    const outcome = await prisma.$transaction(async (tx) => {
      // 1. Check for ANY existing HQ_ADMIN accounts before making changes
      const existingAdmins = await tx.user.findMany({
        where: { role: 'HQ_ADMIN' },
        select: { id: true, email: true, isActive: true, storeId: true }
      });

      if (existingAdmins.length > 0) {
        return {
          status: 'ABORTED_ADMIN_EXISTS' as const,
          existingAdmins
        };
      }

      // 2. Check for any existing user with the same email (case-insensitive)
      const existingEmailUser = await tx.user.findFirst({
        where: { email: { equals: HQ_ADMIN_EMAIL, mode: 'insensitive' } },
        select: { id: true, email: true, role: true }
      });

      if (existingEmailUser) {
        return {
          status: 'ABORTED_EMAIL_EXISTS' as const,
          existingEmailUser
        };
      }

      // 3. Ensure Head Office system record exists (create only if missing)
      let headOffice = await tx.store.findFirst({
        where: { OR: [{ isSystemRecord: true }, { slug: 'head-office' }] }
      });
      let createdHeadOffice = false;

      if (headOffice && !headOffice.isSystemRecord) {
        throw new Error(
          'A non-system store already uses slug "head-office". Aborting to preserve data integrity.'
        );
      }

      if (!headOffice) {
        headOffice = await tx.store.create({
          data: {
            name: 'SportAssist Head Office',
            slug: 'head-office',
            city: 'Bengaluru',
            timezone: 'Asia/Kolkata',
            openingHours: DEFAULT_WEEKLY_OPENING_HOURS as unknown as Prisma.InputJsonValue,
            isSystemRecord: true,
            isActive: true
          }
        });
        createdHeadOffice = true;
      }

      // 4. Create the single initial HQ_ADMIN user atomically
      const admin = await tx.user.create({
        data: {
          storeId: headOffice.id,
          name: HQ_ADMIN_NAME,
          email: HQ_ADMIN_EMAIL,
          passwordHash,
          role: 'HQ_ADMIN',
          isActive: true
        },
        select: {
          id: true,
          storeId: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true
        }
      });

      // Set transaction-local RLS context before inserting audit log
      await tx.$executeRaw`SELECT set_config('app.current_store_id', ${headOffice.id}, true)`;
      await tx.$executeRaw`SELECT set_config('app.current_role', 'HQ_ADMIN', true)`;
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'false', true)`;

      await tx.auditLog.create({
        data: {
          storeId: headOffice.id,
          userId: admin.id,
          action: 'HQ_ADMIN_BOOTSTRAPPED',
          entityType: 'USER',
          entityId: admin.id,
          details: { createdHeadOffice }
        }
      });

      return {
        status: 'CREATED' as const,
        createdHeadOffice,
        headOfficeId: headOffice.id,
        admin
      };
    }, {
      maxWait: 10000,
      timeout: 30000
    });

    if (outcome.status === 'ABORTED_ADMIN_EXISTS') {
      console.log(
        `Bootstrap stopped safely: ${outcome.existingAdmins.length} HQ_ADMIN account(s) already exist (${outcome.existingAdmins
          .map((a) => `${a.email} [${a.isActive ? 'active' : 'inactive'}]`)
          .join(', ')}). No accounts were created or modified.`
      );
      return;
    }

    if (outcome.status === 'ABORTED_EMAIL_EXISTS') {
      console.error(
        `Bootstrap stopped safely: a user with email "${outcome.existingEmailUser.email}" already exists with role ${outcome.existingEmailUser.role}. No changes were made.`
      );
      process.exitCode = 1;
      return;
    }

    console.log(
      `Bootstrap complete: ${
        outcome.createdHeadOffice ? 'Created' : 'Reused existing'
      } Head Office (${outcome.headOfficeId}) and created HQ_ADMIN "${outcome.admin.email}" (id: ${
        outcome.admin.id
      }).`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Bootstrap failed:', err instanceof Error ? err.message : 'Unexpected error');
  process.exitCode = 1;
});
