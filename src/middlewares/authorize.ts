import type { RequestHandler } from 'express';
import { AppError } from '@/core/errors/app-error';
import type { Permission } from '@/shared';

/** 403 unless the signed-in user has ALL of the listed permissions. Run after `authenticate`. */
export const authorize =
  (...required: Permission[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.auth) throw AppError.unauthorized();
    const missing = required.filter((p) => !req.auth?.permissions.includes(p));
    if (missing.length > 0) throw AppError.forbidden();
    next();
  };
