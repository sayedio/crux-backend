import { Router } from 'express';
import { pingDb } from '@/core/db/connection';
import { AppError } from '@/core/errors/app-error';
import { sendSuccess } from '@/core/http/response';

/** Liveness: the process is up. No dependencies (so it is mounted before the DB-connect middleware). */
export const liveRoutes = Router();
liveRoutes.get('/', (_req, res) => {
  sendSuccess(res, { message: 'Alive', data: { status: 'ok', uptime: Math.round(process.uptime()) } });
});

/** Readiness: dependencies are reachable. */
export const readyRoutes = Router();
readyRoutes.get('/', async (_req, res) => {
  const mongoUp = await pingDb(1000);
  if (!mongoUp) throw AppError.unavailable('The database is not reachable.');
  sendSuccess(res, { message: 'Ready', data: { mongo: 'up', redis: 'disabled' } });
});
