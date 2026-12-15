import type { ErrorRequestHandler } from 'express';
import { env } from '@/config/env';
import { normalizeError } from '@/core/errors/normalize-error';
import { logger } from '@/core/logger';
import { clearAuthCookies } from '@/core/security/cookies';
import type { ApiErrorResponse } from '@/shared';

/** The single place that turns any error into the `ApiErrorResponse` envelope. */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const appError = normalizeError(err);
  const log = req.log ?? logger;

  if (appError.statusCode >= 500) {
    log.error({ err, cause: appError.cause, code: appError.code }, appError.message);
  } else {
    log.warn(
      { code: appError.code, statusCode: appError.statusCode, path: req.originalUrl },
      appError.message,
    );
  }

  const body: ApiErrorResponse = {
    success: false,
    statusCode: appError.statusCode,
    message: appError.message,
    error: {
      code: appError.code,
      ...(appError.details && { details: appError.details }),
    },
    requestId: String(req.id),
    ...(env.NODE_ENV === 'development' && appError.stack && { stack: appError.stack }),
  };

  if (appError.headers) res.set(appError.headers);
  if (appError.clearAuthCookies) clearAuthCookies(res);
  res.status(appError.statusCode).json(body);
};
