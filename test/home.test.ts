import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request, startTestApp, stopTestApp } from './helpers';

let app: Express;
beforeAll(async () => {
  app = await startTestApp();
});
afterAll(stopTestApp);

describe('home and not-found routes', () => {
  it('GET / returns a welcome payload without authentication', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      statusCode: 200,
      data: { name: 'Crux Doctor Tracker API', status: 'ok', apiBase: '/api/v1', docs: '/api/docs' },
    });
  });

  it.each([
    ['get', '/nope'],
    ['get', '/api/v1/nope'],
    ['post', '/unknown'],
    ['delete', '/somewhere/else'],
  ] as const)('%s %s answers 404 with the standard error envelope', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      statusCode: 404,
      error: { code: 'ROUTE_NOT_FOUND' },
    });
    expect(res.body.message).toContain(path);
    expect(res.body.requestId).toBeTruthy();
  });
});
