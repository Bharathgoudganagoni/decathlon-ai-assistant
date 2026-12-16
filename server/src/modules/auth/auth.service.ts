
import crypto from 'crypto';
import { prisma } from '../../db/prisma';
import { withTenantTransaction } from '../../db/tenantContext';
import { ForbiddenError, UnauthorizedError } from '../../utils/errors';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  UserRole,
  verifyRefreshToken
} from '../../utils/jwt';
import { hashPassword, verifyPassword } from '../../utils/password';
import { recordAuditLog } from '../audit/audit.service';

const REFRESH_TTL_DAYS = 7;

function buildAuthUserResponse(user: {
  id: string;
  storeId: string;
  name: string;
  email: string;
  role: string;
  store: {
    id: string;
    name: string;
    slug: string;
    isSystemRecord: boolean;
    timezone: string;
  };
}) {
  return {
    id: user.id,
    storeId: user.storeId,
    name: user.name,
    email: user.email,
    role: user.role as UserRole,
    store: {
      id: user.store.id,
      name: user.store.name,
      slug: user.store.slug,
      isSystemRecord: user.store.isSystemRecord,
      timezone: user.store.timezone
    }
  };
}

export async function loginWithEmailPassword(
  email: string,
  password: string
) {
  const normalizedEmail = email.trim().toLowerCase();

  const users = await prisma.user.findMany({
    where: {
      email: { equals: normalizedEmail, mode: 'insensitive' }
    },
    include: { store: true },
    take: 1
  });

  const user = users[0];

  if (!user) {
    throw new UnauthorizedError(
      'Invalid email or password',
      'INVALID_CREDENTIALS'
    );
  }

  const valid = await verifyPassword(password, user.passwordHash);

  if (!valid) {
    throw new UnauthorizedError(
      'Invalid email or password',
      'INVALID_CREDENTIALS'
    );
  }

  if (!user.isActive) {
    throw new ForbiddenError(
      'Your account has been deactivated',
      'ACCOUNT_INACTIVE'
    );
  }

  if (!user.store.isActive) {
    throw new ForbiddenError(
      'Your store is currently inactive',
      'STORE_INACTIVE'
    );
  }

  const jti = crypto.randomUUID();

  const accessToken = signAccessToken({
    sub: user.id,
    storeId: user.storeId,
    role: user.role as UserRole,
    email: user.email,
    name: user.name
  });

  const refreshToken = signRefreshToken({
    sub: user.id,
    storeId: user.storeId,
    jti
  });

  const expiresAt = new Date(
    Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  await withTenantTransaction(
    { storeId: user.storeId, role: 'SYSTEM' },
    async (tx) => {
      await tx.refreshToken.create({
        data: {
          id: jti,
          storeId: user.storeId,
          userId: user.id,
          tokenHash: hashToken(refreshToken),
          expiresAt
        }
      });

      await recordAuditLog(
        {
          storeId: user.storeId,
          userId: user.id,
          action: 'AUTH_LOGIN',
          entityType: 'USER',
          entityId: user.id,
          details: { role: user.role }
        },
        tx
      );
    }
  );

  return {
    accessToken,
    refreshToken,
    user: buildAuthUserResponse(user)
  };
}

export async function rotateRefreshToken(rawToken: string) {
  let payload;

  try {
    payload = verifyRefreshToken(rawToken);
  } catch {
    throw new UnauthorizedError(
      'Invalid or expired refresh token',
      'INVALID_REFRESH_TOKEN'
    );
  }

  const tokenHash = hashToken(rawToken);

  return withTenantTransaction(
    { storeId: payload.storeId, role: 'SYSTEM' },
    async (tx) => {
      const existing = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: {
          user: {
            include: { store: true }
          }
        }
      });

      if (
        !existing ||
        existing.revokedAt !== null ||
        existing.expiresAt < new Date() ||
        existing.userId !== payload.sub ||
        existing.storeId !== payload.storeId ||
        existing.id !== payload.jti
      ) {
        throw new UnauthorizedError(
          'Refresh session is no longer valid',
          'INVALID_REFRESH_TOKEN'
        );
      }

      const { user } = existing;

      if (!user.isActive || !user.store.isActive) {
        throw new ForbiddenError('Account or store is inactive');
      }

      const newJti = crypto.randomUUID();

      const newAccessToken = signAccessToken({
        sub: user.id,
        storeId: user.storeId,
        role: user.role as UserRole,
        email: user.email,
        name: user.name
      });

      const newRefreshToken = signRefreshToken({
        sub: user.id,
        storeId: user.storeId,
        jti: newJti
      });

      const expiresAt = new Date(
        Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000
      );

      // Revoke only if the existing token is still active.
      const revoked = await tx.refreshToken.updateMany({
        where: {
          id: existing.id,
          storeId: payload.storeId,
          revokedAt: null
        },
        data: { revokedAt: new Date() }
      });

      if (revoked.count !== 1) {
        throw new UnauthorizedError(
          'Refresh session is no longer valid',
          'INVALID_REFRESH_TOKEN'
        );
      }

      await tx.refreshToken.create({
        data: {
          id: newJti,
          storeId: user.storeId,
          userId: user.id,
          tokenHash: hashToken(newRefreshToken),
          expiresAt
        }
      });

      return {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        user: buildAuthUserResponse(user)
      };
    }
  );
}

export async function logoutSession(
  rawToken?: string | null,
  userId?: string,
  storeId?: string
) {
  if (rawToken) {
    try {
      const payload = verifyRefreshToken(rawToken);
      const tokenHash = hashToken(rawToken);

      await withTenantTransaction(
        { storeId: payload.storeId, role: 'SYSTEM' },
        async (tx) => {
          await tx.refreshToken.updateMany({
            where: {
              tokenHash,
              userId: payload.sub,
              storeId: payload.storeId,
              revokedAt: null
            },
            data: { revokedAt: new Date() }
          });
        }
      );
    } catch {
      // Logout should remain safe even if the supplied token is invalid.
    }
  }

  if (userId && storeId) {
    await recordAuditLog({
      storeId,
      userId,
      action: 'AUTH_LOGOUT',
      entityType: 'USER',
      entityId: userId
    });
  }
}

export async function getAuthenticatedProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { store: true }
  });

  if (!user) {
    throw new UnauthorizedError('User not found');
  }

  return buildAuthUserResponse(user);
}

export async function changeUserPassword(
  userId: string,
  storeId: string,
  currentPassword: string,
  newPassword: string
) {
  const user = await prisma.user.findUnique({
    where: { id: userId }
  });

  if (!user || user.storeId !== storeId) {
    throw new UnauthorizedError('User not found');
  }

  const valid = await verifyPassword(
    currentPassword,
    user.passwordHash
  );

  if (!valid) {
    throw new UnauthorizedError(
      'Current password is incorrect',
      'INVALID_CREDENTIALS'
    );
  }

  const passwordHash = await hashPassword(newPassword);

  await withTenantTransaction(
    { storeId, role: 'SYSTEM' },
    async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash }
      });

      await tx.refreshToken.updateMany({
        where: {
          userId,
          storeId,
          revokedAt: null
        },
        data: { revokedAt: new Date() }
      });

      await recordAuditLog(
        {
          storeId,
          userId,
          action: 'AUTH_PASSWORD_CHANGED',
          entityType: 'USER',
          entityId: userId
        },
        tx
      );
    }
  );
}
