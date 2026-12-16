import { NextFunction, Request, Response } from 'express';
import { prisma } from '../db/prisma';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';
import { UserRole, verifyAccessToken } from '../utils/jwt';

export interface AuthenticatedUser {
  id: string;
  storeId: string;
  role: UserRole;
  email: string;
  name: string;
  storeSlug: string;
  storeName: string;
  isSystemStore: boolean;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  if (req.cookies && typeof req.cookies.access_token === 'string') {
    return req.cookies.access_token;
  }
  return null;
}

/**
 * Verifies JWT access token AND loads authoritative user + store state from the database.
 * Never trusts store_id from request body, query params, or URL params for authorization.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new UnauthorizedError('Missing authentication token');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { store: true }
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedError('Account is inactive or no longer exists');
    }

    if (!user.store || !user.store.isActive) {
      throw new ForbiddenError('Associated store is inactive');
    }

    // Defense-in-depth: confirm role & store ownership match DB rules
    if (user.role === 'HQ_ADMIN' && !user.store.isSystemRecord) {
      throw new ForbiddenError('Invalid HQ administrator store binding');
    }
    if (user.role === 'STORE_MANAGER' && user.store.isSystemRecord) {
      throw new ForbiddenError('Invalid store manager store binding');
    }

    req.authUser = {
      id: user.id,
      storeId: user.storeId,
      role: user.role as UserRole,
      email: user.email,
      name: user.name,
      storeSlug: user.store.slug,
      storeName: user.store.name,
      isSystemStore: user.store.isSystemRecord
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      return next(new UnauthorizedError());
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      return next(new ForbiddenError('Insufficient role permissions'));
    }
    next();
  };
}

/**
 * Helper to resolve effective target storeId safely.
 * - STORE_MANAGER is ALWAYS locked to their authenticated storeId (never trusts client storeId).
 * - HQ_ADMIN may specify a target storeId when managing stores, or defaults to their Head Office storeId.
 */
export function resolveAuthorizedStoreId(req: Request, requestedStoreId?: string | null): string {
  const auth = req.authUser;
  if (!auth) throw new UnauthorizedError();

  if (auth.role === 'STORE_MANAGER') {
    if (requestedStoreId && requestedStoreId !== auth.storeId) {
      throw new ForbiddenError('Cross-store access is forbidden');
    }
    return auth.storeId;
  }

  return requestedStoreId || auth.storeId;
}
