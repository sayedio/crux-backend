import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { API_PREFIX, LIMITS } from '@/config/constants';
import { corsOrigins, env } from '@/config/env';
import { createDocsRouter } from '@/docs/docs.routes';
import { csrfProtection } from '@/middlewares/csrf-protection';
import { errorHandler } from '@/middlewares/error-handler';
import { ensureDb } from '@/middlewares/ensure-db';
import { httpLogger } from '@/middlewares/http-logger';
import { notFound } from '@/middlewares/not-found';
import { globalLimiter } from '@/middlewares/rate-limit';
import { requestId } from '@/middlewares/request-id';
import { homeRoutes } from '@/modules/home/home.routes';
import { liveRoutes, readyRoutes } from '@/modules/health/health.routes';
import { apiRouter } from '@/modules';
import { registerEventListeners } from '@/modules/listeners';

/** Builds the Express app without listening, so tests (supertest) and Vercel can use it directly. */
export interface CreateAppOptions {
  /** Test seam: register extra routes just before the 404 handler. */
  beforeNotFound?: (app: Express) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  registerEventListeners();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestId);
  app.use(httpLogger);
  // API reference: public, needs its own (more permissive) CSP, so it is mounted before the global helmet.
  if (env.API_DOCS_ENABLED) app.use('/api/docs', createDocsRouter());
  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigins,
      credentials: true,
      exposedHeaders: ['X-Request-ID', 'Location', 'Retry-After', 'RateLimit', 'RateLimit-Policy'],
    }),
  );
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: LIMITS.JSON_BODY }));
  app.use(cookieParser());
  app.use(globalLimiter);

  // Public landing route (no database).
  app.use('/', homeRoutes);

  // Public health endpoints. Liveness needs no database.
  app.use(`${API_PREFIX}/health/live`, liveRoutes);

  app.use(ensureDb);
  app.use(`${API_PREFIX}/health/ready`, readyRoutes);

  app.use(API_PREFIX, csrfProtection, apiRouter);

  options.beforeNotFound?.(app);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
