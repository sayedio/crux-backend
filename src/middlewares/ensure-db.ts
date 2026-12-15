import type { RequestHandler } from 'express';
import { connectDb } from '@/core/db/connection';
import { AppError } from '@/core/errors/app-error';
import { logger } from '@/core/logger';

/**
 * Lazily connects to MongoDB on first use and reuses the connection afterwards. This makes the same app
 * work as a long-lived server and as a serverless function (Vercel), where there is no boot hook.
 */
export const ensureDb: RequestHandler = async (_req, _res, next) => {
  try {
    await connectDb();
  } catch (err) {
    logger.error({ err }, 'database connection failed');
    throw AppError.unavailable('The database is not reachable.');
  }
  next();
};
