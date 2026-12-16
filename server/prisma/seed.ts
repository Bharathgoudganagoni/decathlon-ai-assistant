import path from 'path';
import dotenv from 'dotenv';
import { Prisma, PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/utils/password';
import { DEFAULT_WEEKLY_OPENING_HOURS } from '../src/modules/store-settings/openingHours';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });

const prisma = new PrismaClient();

async function main() {
  console.log('--- SportAssist AI Safe Seed Script ---');

  // 1. Ensure Head Office system record exists (do NOT duplicate)
  let headOffice = await prisma.store.findFirst({
    where: { OR: [{ isSystemRecord: true }, { slug: 'head-office' }] }
  });

  if (!headOffice) {
    headOffice = await prisma.store.create({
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
    console.log(`Created Head Office record: ${headOffice.id}`);
  } else {
    console.log(`Head Office record already exists: ${headOffice.id} (${headOffice.slug})`);
  }

  // 2. Create initial HQ Admin ONLY if credentials are provided via environment variables
  const hqEmail = process.env.SEED_HQ_ADMIN_EMAIL?.trim().toLowerCase();
  const hqPassword = process.env.SEED_HQ_ADMIN_PASSWORD;
  const hqName = process.env.SEED_HQ_ADMIN_NAME?.trim() || 'Head Office Admin';

  if (hqEmail && hqPassword) {
    const existingHqUser = await prisma.user.findFirst({
      where: { email: { equals: hqEmail, mode: 'insensitive' } }
    });
    if (!existingHqUser) {
      const passwordHash = await hashPassword(hqPassword);
      const admin = await prisma.user.create({
        data: {
          storeId: headOffice.id,
          name: hqName,
          email: hqEmail,
          passwordHash,
          role: 'HQ_ADMIN',
          isActive: true
        }
      });
      console.log(`Created HQ_ADMIN user: ${admin.email}`);
    } else {
      console.log(`HQ_ADMIN user already exists: ${existingHqUser.email}`);
    }
  } else {
    console.log(
      'Skipping HQ_ADMIN creation: set SEED_HQ_ADMIN_EMAIL and SEED_HQ_ADMIN_PASSWORD in .env to provision an initial admin.'
    );
  }

  // 3. Ensure development test store exists if SEED_TEST_STORE_SLUG is set (default decathlon-hyderabad)
  const testStoreSlug = (process.env.SEED_TEST_STORE_SLUG || 'decathlon-hyderabad').trim().toLowerCase();
  const testStoreName = (process.env.SEED_TEST_STORE_NAME || 'Decathlon Hyderabad').trim();

  let testStore = await prisma.store.findUnique({ where: { slug: testStoreSlug } });
  if (!testStore) {
    testStore = await prisma.store.create({
      data: {
        name: testStoreName,
        slug: testStoreSlug,
        address: 'Plot 12, Madhapur Main Road, Hyderabad',
        city: 'Hyderabad',
        timezone: 'Asia/Kolkata',
        openingHours: DEFAULT_WEEKLY_OPENING_HOURS as unknown as Prisma.InputJsonValue,
        isSystemRecord: false,
        isActive: true
      }
    });
    console.log(`Created test retail store: ${testStore.name} (slug: ${testStore.slug})`);
  } else {
    console.log(`Test retail store already exists: ${testStore.name} (slug: ${testStore.slug})`);
  }

  // 4. Create test store manager ONLY if credentials are provided via environment variables
  const mgrEmail = process.env.SEED_TEST_MANAGER_EMAIL?.trim().toLowerCase();
  const mgrPassword = process.env.SEED_TEST_MANAGER_PASSWORD;
  const mgrName = process.env.SEED_TEST_MANAGER_NAME?.trim() || 'Store Manager';

  if (mgrEmail && mgrPassword) {
    const existingMgr = await prisma.user.findFirst({
      where: { email: { equals: mgrEmail, mode: 'insensitive' } }
    });
    if (!existingMgr) {
      const passwordHash = await hashPassword(mgrPassword);
      const mgr = await prisma.user.create({
        data: {
          storeId: testStore.id,
          name: mgrName,
          email: mgrEmail,
          passwordHash,
          role: 'STORE_MANAGER',
          isActive: true
        }
      });
      console.log(`Created STORE_MANAGER user: ${mgr.email} -> ${testStore.slug}`);
    } else {
      console.log(`STORE_MANAGER user already exists: ${existingMgr.email}`);
    }
  } else {
    console.log(
      'Skipping STORE_MANAGER creation: set SEED_TEST_MANAGER_EMAIL and SEED_TEST_MANAGER_PASSWORD in .env to provision a demo store manager.'
    );
  }
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
