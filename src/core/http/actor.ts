import type { Request } from 'express';
import type { Actor, AuthContext } from '@/modules/auth/auth.types';
import { AppError } from '../errors/app-error';

/** Builds the acting-user description for services/events. Must run behind `authenticate`. */
export function actorFrom(req: Request): Actor {
  if (!req.auth) throw AppError.unauthorized();
  return {
    userId: req.auth.userId,
    role: req.auth.role,
    requestId: String(req.id),
    ip: req.ip ?? '',
    userAgent: (req.get('user-agent') ?? '').slice(0, 512),
  };
}

export const clientInfo = (req: Request) => ({
  ip: req.ip ?? '',
  userAgent: (req.get('user-agent') ?? '').slice(0, 512),
  requestId: String(req.id),
});

/** The authenticated context; throws 401 if `authenticate` did not run. */
export function authOf(req: Request): AuthContext {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}
