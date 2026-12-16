import { prisma } from '../../db/prisma';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { hashPassword } from '../../utils/password';
import { recordAuditLog } from '../audit/audit.service';

function sanitizeUser(user: {
  id: string;
  storeId: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  store?: { id: string; name: string; slug: string; isSystemRecord: boolean };
}) {
  return {
    id: user.id,
    storeId: user.storeId,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    ...(user.store ? { store: user.store } : {})
  };
}

export async function listStoreManagers(filterStoreId?: string) {
  const users = await prisma.user.findMany({
    where: {
      role: 'STORE_MANAGER',
      ...(filterStoreId ? { storeId: filterStoreId } : {})
    },
    include: {
      store: { select: { id: true, name: true, slug: true, isSystemRecord: true } }
    },
    orderBy: { createdAt: 'desc' }
  });
  return users.map(sanitizeUser);
}

export async function createStoreManager(
  hqAdminId: string,
  hqStoreId: string,
  input: {
    storeId: string;
    name: string;
    email: string;
    password: string;
    isActive?: boolean;
  }
) {
  const store = await prisma.store.findUnique({ where: { id: input.storeId } });
  if (!store) {
    throw new NotFoundError('Target store not found');
  }
  if (store.isSystemRecord) {
    throw new AppError('Store managers cannot be assigned to Head Office', 400, 'INVALID_STORE');
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const existingEmail = await prisma.user.findFirst({
    where: { email: { equals: normalizedEmail, mode: 'insensitive' } }
  });
  if (existingEmail) {
    throw new ConflictError('A user with this email already exists', 'EMAIL_TAKEN');
  }

  const passwordHash = await hashPassword(input.password);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        storeId: input.storeId,
        name: input.name.trim(),
        email: normalizedEmail,
        passwordHash,
        role: 'STORE_MANAGER',
        isActive: input.isActive ?? true
      },
      include: {
        store: { select: { id: true, name: true, slug: true, isSystemRecord: true } }
      }
    });

    await recordAuditLog(
      {
        storeId: hqStoreId,
        userId: hqAdminId,
        action: 'STORE_MANAGER_CREATED',
        entityType: 'USER',
        entityId: user.id,
        details: { targetStoreId: input.storeId, email: normalizedEmail }
      },
      tx
    );

    return user;
  });

  return sanitizeUser(created);
}

export async function updateStoreManager(
  hqAdminId: string,
  hqStoreId: string,
  userId: string,
  input: {
    name?: string;
    email?: string;
    password?: string;
    storeId?: string;
    isActive?: boolean;
  }
) {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    throw new NotFoundError('Manager not found');
  }
  if (existing.role !== 'STORE_MANAGER') {
    throw new ForbiddenError('Cannot modify non-manager account via this endpoint');
  }

  if (input.storeId && input.storeId !== existing.storeId) {
    const targetStore = await prisma.store.findUnique({ where: { id: input.storeId } });
    if (!targetStore || targetStore.isSystemRecord) {
      throw new AppError('Target store must be a valid retail store', 400, 'INVALID_STORE');
    }
  }

  const normalizedEmail = input.email ? input.email.trim().toLowerCase() : undefined;
  if (normalizedEmail && normalizedEmail !== existing.email.toLowerCase()) {
    const dup = await prisma.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' }, id: { not: userId } }
    });
    if (dup) {
      throw new ConflictError('Email is already in use by another user', 'EMAIL_TAKEN');
    }
  }

  const passwordHash = input.password ? await hashPassword(input.password) : undefined;

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: userId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
        ...(passwordHash !== undefined ? { passwordHash } : {}),
        ...(input.storeId !== undefined ? { storeId: input.storeId } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
      },
      include: {
        store: { select: { id: true, name: true, slug: true, isSystemRecord: true } }
      }
    });

    if (input.isActive === false) {
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
    }

    await recordAuditLog(
      {
        storeId: hqStoreId,
        userId: hqAdminId,
        action: 'STORE_MANAGER_UPDATED',
        entityType: 'USER',
        entityId: userId,
        details: { targetStoreId: user.storeId, updatedFields: Object.keys(input) }
      },
      tx
    );

    return user;
  });

  return sanitizeUser(updated);
}
