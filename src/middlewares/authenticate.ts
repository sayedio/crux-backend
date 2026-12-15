import type { Request, RequestHandler } from 'express';
import { COOKIES } from '@/config/constants';
import { AppError } from '@/core/errors/app-error';
import { requestContext } from '@/core/http/request-context';
import { verifyAccessToken } from '@/core/security/tokens';
import { getUserAuthState } from '@/modules/auth/user-auth-cache';
import { ERROR_CODES, ROLE_PERMISSIONS } from '@/shared';

function extractToken(req: Request): string | undefined {
  const cookie: unknown = req.cookies?.[COOKIES.ACCESS];
  if (typeof cookie === 'string' && cookie) return cookie;
  const header = req.get('authorization');
  if (header?.toLowerCase().startsWith('bearer ')) return header.slice(7).trim() || undefined;
  return undefined;
}

/**
 * Verifies the access token (cookie or Bearer), loads the user's current role/status through a 30 s
 * cache, and sets `req.auth`. The role comes from the DB copy, not the token, so role changes apply fast.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) throw AppError.unauthorized();

  const result = await verifyAccessToken(token);
  if (!result.ok) {
    throw result.reason === 'expired'
      ? AppError.unauthorized('Your session has expired.', ERROR_CODES.AUTH_TOKEN_EXPIRED)
      : AppError.unauthorized('Your session is not valid. Sign in again.', ERROR_CODES.AUTH_TOKEN_INVALID);
  }

  const user = await getUserAuthState(result.userId);
  if (!user || user.tokenVersion !== result.tokenVersion) {
    throw AppError.unauthorized('Your session is not valid. Sign in again.', ERROR_CODES.AUTH_TOKEN_INVALID);
  }
  if (user.status !== 'ACTIVE') {
    throw AppError.unauthorized('This account has been disabled.', ERROR_CODES.AUTH_USER_DISABLED);
  }

  req.auth = {
    userId: result.userId,
    role: user.role,
    permissions: ROLE_PERMISSIONS[user.role],
    sessionId: result.sessionId,
  };
  const store = requestContext.getStore();
  if (store) store.userId = result.userId;
  next();
};
