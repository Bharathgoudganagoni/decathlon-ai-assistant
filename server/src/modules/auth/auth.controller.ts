import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import { UnauthorizedError } from '../../utils/errors';
import { changePasswordSchema, loginSchema, refreshSchema } from './auth.schema';
import {
  changeUserPassword,
  getAuthenticatedProfile,
  loginWithEmailPassword,
  logoutSession,
  rotateRefreshToken
} from './auth.service';

const REFRESH_COOKIE_NAME = 'sportassist_refresh_token';

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

export async function loginController(req: Request, res: Response, next: NextFunction) {
  try {
    const body = loginSchema.parse(req.body);
    const result = await loginWithEmailPassword(body.email, body.password);
    setRefreshCookie(res, result.refreshToken);
    res.json({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: result.user
    });
  } catch (err) {
    next(err);
  }
}

export async function refreshController(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = refreshSchema.parse(req.body ?? {});
    const token =
      parsed.refreshToken ||
      (typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
        ? req.cookies[REFRESH_COOKIE_NAME]
        : null);

    if (!token) {
      throw new UnauthorizedError('Missing refresh token', 'MISSING_REFRESH_TOKEN');
    }

    const result = await rotateRefreshToken(token);
    setRefreshCookie(res, result.refreshToken);
    res.json({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: result.user
    });
  } catch (err) {
    next(err);
  }
}

export async function logoutController(req: Request, res: Response, next: NextFunction) {
  try {
    const token =
      (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null) ||
      (typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
        ? req.cookies[REFRESH_COOKIE_NAME]
        : null);

    await logoutSession(token, req.authUser?.id, req.authUser?.storeId);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

export async function meController(req: Request, res: Response, next: NextFunction) {
  try {
    const profile = await getAuthenticatedProfile(req.authUser!.id);
    res.json({ user: profile });
  } catch (err) {
    next(err);
  }
}

export async function changePasswordController(req: Request, res: Response, next: NextFunction) {
  try {
    const body = changePasswordSchema.parse(req.body);
    await changeUserPassword(
      req.authUser!.id,
      req.authUser!.storeId,
      body.currentPassword,
      body.newPassword
    );
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
    res.json({ success: true, message: 'Password updated successfully' });
  } catch (err) {
    next(err);
  }
}
