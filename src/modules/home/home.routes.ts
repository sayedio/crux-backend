import { Router } from 'express';
import { API_PREFIX } from '@/config/constants';
import { env } from '@/config/env';
import { sendSuccess } from '@/core/http/response';

/** Public landing route: confirms the API is up and tells a visitor where things are. No database needed. */
export const homeRoutes = Router();
homeRoutes.get('/', (_req, res) => {
  sendSuccess(res, {
    message: 'Crux Doctor Tracker API is running',
    data: {
      name: 'Crux Doctor Tracker API',
      version: '1.0.0',
      status: 'ok',
      apiBase: API_PREFIX,
      health: `${API_PREFIX}/health/live`,
      docs: env.API_DOCS_ENABLED ? '/api/docs' : null,
    },
  });
});
