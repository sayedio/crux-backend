import type { RequestHandler } from 'express';
import { COOKIES, CSRF_HEADER } from '@/config/constants';
import { AppError } from '@/core/errors/app-error';
import { csrfTokensMatch } from '@/core/security/csrf';
import { ERROR_CODES } from '@/shared';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Double-submit CSRF check for unsafe methods: header `X-CSRF-Token` must equal cookie `dt_csrf`. */
export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }
  const header = req.get(CSRF_HEADER);
  const cookie: unknown = req.cookies?.[COOKIES.CSRF];
  if (!csrfTokensMatch(header, typeof cookie === 'string' ? cookie : undefined)) {
    throw AppError.forbidden(
      'Your request could not be verified. Refresh and try again.',
      ERROR_CODES.CSRF_INVALID,
    );
  }
  next();
};
