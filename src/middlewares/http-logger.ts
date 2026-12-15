import type { Request } from 'express';
import { pinoHttp } from 'pino-http';
import { API_PREFIX } from '@/config/constants';
import { logger } from '@/core/logger';

/** Request logging without bodies/PII: route, status, duration and user id only. */
export const httpLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as Request).id,
  autoLogging: { ignore: (req) => req.url?.startsWith(`${API_PREFIX}/health/live`) ?? false },
  customProps: (req) => {
    const userId = (req as Request).auth?.userId;
    return userId ? { userId } : {};
  },
  serializers: {
    req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url }),
    res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
  },
});
