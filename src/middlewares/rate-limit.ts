import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RATE_TIERS, type RateTier } from '@/config/constants';
import { env } from '@/config/env';
import { AppError } from '@/core/errors/app-error';

const ipKey = (req: Request): string => ipKeyGenerator(req.ip ?? '0.0.0.0');
const userKey = (req: Request): string => req.auth?.userId ?? ipKey(req);

interface LimiterOptions {
  key?: (req: Request) => string;
  skipSuccessfulRequests?: boolean;
  skip?: (req: Request) => boolean;
}

/** Limiter factory. All limits are multiplied by RATE_LIMIT_MULTIPLIER. Errors use the standard envelope. */
export function createLimiter(tier: RateTier, options: LimiterOptions = {}): RequestHandler {
  const { windowMs, limit } = RATE_TIERS[tier];
  const key = options.key ?? ipKey;
  return rateLimit({
    windowMs,
    limit: Math.max(1, Math.round(limit * env.RATE_LIMIT_MULTIPLIER)),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    identifier: tier,
    keyGenerator: (req) => `${tier}:${key(req as Request)}`,
    ...(options.skipSuccessfulRequests && { skipSuccessfulRequests: true }),
    ...(options.skip && { skip: (req) => options.skip?.(req as Request) ?? false }),
    handler: (req, _res, next) => {
      const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
      const retryAfter = resetTime ? (resetTime.getTime() - Date.now()) / 1000 : windowMs / 1000;
      next(
        AppError.tooManyRequests(
          `Too many requests. Try again in ${Math.max(1, Math.ceil(retryAfter))} seconds.`,
          retryAfter,
        ),
      );
    },
  });
}

const bodyEmail = (req: Request): string => {
  const body = req.body as { email?: unknown } | undefined;
  return typeof body?.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
};

export const globalLimiter = createLimiter('global', {
  skip: (req) => req.path.startsWith('/api/v1/health'),
});
export const loginByIpLimiter = createLimiter('loginByIp');
/** Counts FAILED logins only (successful ones are skipped), keyed by IP + email. */
export const loginByAccountLimiter = createLimiter('loginByAccount', {
  key: (req) => `${ipKey(req)}:${bodyEmail(req)}`,
  skipSuccessfulRequests: true,
});
export const refreshLimiter = createLimiter('refresh');
export const authSensitiveLimiter = createLimiter('authSensitive', { key: userKey });
export const readLimiter = createLimiter('read', { key: userKey });
export const writeLimiter = createLimiter('write', { key: userKey });
export const analyticsLimiter = createLimiter('analytics', { key: userKey });
export const adminLimiter = createLimiter('admin', { key: userKey });

/** GET/HEAD → read tier, everything else → write tier. Apply after `authenticate`. */
export const methodLimiter: RequestHandler = (req, res, next) => {
  const limiter = req.method === 'GET' || req.method === 'HEAD' ? readLimiter : writeLimiter;
  limiter(req, res, next);
};
