import pino from 'pino';
import { env, isTest, isVercel } from '@/config/env';
import { currentRequestId } from '../http/request-context';

export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.currentPassword',
  '*.newPassword',
];

const usePretty = env.NODE_ENV === 'development' && !isVercel && !isTest;

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  mixin: () => {
    const reqId = currentRequestId();
    return reqId ? { reqId } : {};
  },
  ...(usePretty && {
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
    },
  }),
});
