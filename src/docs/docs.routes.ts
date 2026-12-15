import { Scalar } from '@scalar/express-api-reference';
import { Router } from 'express';
import helmet from 'helmet';
import { buildOpenApiDocument } from './openapi';

/**
 * Interactive API reference (Scalar) + the raw OpenAPI document. Mounted before the app-wide helmet because
 * the reference UI needs a more permissive Content-Security-Policy than the JSON API.
 */
export function createDocsRouter(): Router {
  const router = Router();
  const document = buildOpenApiDocument();

  router.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://cdn.jsdelivr.net', 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          workerSrc: ["'self'", 'blob:'],
        },
      },
    }),
  );
  router.get('/openapi.json', (_req, res) => {
    res.json(document);
  });
  router.get('/', Scalar({ url: '/api/docs/openapi.json', pageTitle: 'Crux Doctor Tracker API' }));
  return router;
}
