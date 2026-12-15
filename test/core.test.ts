import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '@/core/errors/app-error';
import { validate } from '@/middlewares/validate';
import { z } from 'zod';
import { ERROR_CODES } from '@/shared';
import { Client, request, startTestApp, stopTestApp } from './helpers';

let app: Express;

beforeAll(async () => {
  app = await startTestApp({
    beforeNotFound: (a) => {
      a.get('/api/v1/_test/boom', () => {
        throw new Error('database password is hunter2');
      });
      a.get('/api/v1/_test/app-error', () => {
        throw AppError.conflict('Nope.', ERROR_CODES.VERSION_CONFLICT);
      });
      a.post(
        '/api/v1/_test/validate',
        validate({ body: z.strictObject({ name: z.string().min(2), age: z.coerce.number().int() }) }),
        (req, res) => {
          res.json(req.validated.body);
        },
      );
    },
  });
});
afterAll(stopTestApp);

describe('health', () => {
  it('GET /health/live → 200 envelope', async () => {
    const res = await request(app).get('/api/v1/health/live');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, statusCode: 200, data: { status: 'ok' } });
  });
  it('GET /health/ready → mongo up', async () => {
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ mongo: 'up', redis: 'disabled' });
  });
  it('sets and echoes X-Request-ID', async () => {
    const res = await request(app).get('/api/v1/health/live').set('X-Request-ID', 'my-request-id-123');
    expect(res.headers['x-request-id']).toBe('my-request-id-123');
    const res2 = await request(app).get('/api/v1/health/live').set('X-Request-ID', 'bad id!');
    expect(res2.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('error handling', () => {
  it('unknown route → 404 ROUTE_NOT_FOUND envelope', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      statusCode: 404,
      error: { code: 'ROUTE_NOT_FOUND' },
    });
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
  });
  it('malformed JSON → 400 MALFORMED_JSON', async () => {
    const res = await request(app)
      .post('/api/v1/_test/validate')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALFORMED_JSON');
  });
  it('AppError keeps its status and code', async () => {
    const res = await request(app).get('/api/v1/_test/app-error');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('VERSION_CONFLICT');
  });
  it('unexpected error → 500 with generic message and no internals', async () => {
    const res = await request(app).get('/api/v1/_test/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
    expect(res.body.stack).toBeUndefined();
  });
  it('validation failure → 422 with per-field details', async () => {
    const client = new Client(app);
    await client.get('/api/v1/auth/csrf');
    const res = await client.post('/api/v1/_test/validate', { name: 'a', extra: 1 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'extra']));
    expect(res.body.error.details[0].location).toBe('body');
  });
  it('validation passes and coerces', async () => {
    const client = new Client(app);
    await client.get('/api/v1/auth/csrf');
    const res = await client.post('/api/v1/_test/validate', { name: 'ab', age: '5' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: 'ab', age: 5 });
  });
  it('oversized body → 413', async () => {
    const res = await request(app)
      .post('/api/v1/_test/validate')
      .send({ name: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
