import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Must run before '@/config/env' is first imported: shrinks every limit (read 300 -> 30/min, global 1000 -> 100, login by IP 30 -> 3, failed logins per account 5 -> 1).
vi.hoisted(() => {
  process.env['RATE_LIMIT_MULTIPLIER'] = '0.1';
});

import type { Express } from 'express';
import {
  clearDatabase,
  createUser,
  loginAs,
  request,
  startTestApp,
  stopTestApp,
  Client,
  type Client as ClientType,
} from './helpers';

let app: Express;
let admin: ClientType;

beforeAll(async () => {
  app = await startTestApp();
  await clearDatabase();
  admin = (await loginAs(app, 'ADMIN')).client;
});
afterAll(stopTestApp);

describe('rate limiting', () => {
  it('answers with the standard 429 envelope and Retry-After once the read tier is used up', async () => {
    for (let i = 0; i < 30; i++) {
      const res = await admin.get('/api/v1/doctors');
      expect(res.status).toBe(200);
    }
    const last = await admin.get('/api/v1/doctors');
    expect(last.status).toBe(429);
    expect(last.body).toMatchObject({ success: false, statusCode: 429, error: { code: 'RATE_LIMITED' } });
    expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('never rate-limits the health probes', async () => {
    for (let i = 0; i < 30; i++) {
      const res = await request(app).get('/api/v1/health/live');
      expect(res.status).toBe(200);
    }
  });

  it('throttles repeated failed logins for the same account', async () => {
    const user = await createUser({ role: 'VIEWER' });
    const client = new Client(app);
    await client.call('get', '/api/v1/auth/csrf');
    const first = await client.post('/api/v1/auth/login', {
      email: user.email,
      password: 'Wrong-Password-1',
    });
    const second = await client.post('/api/v1/auth/login', {
      email: user.email,
      password: 'Wrong-Password-1',
    });
    expect(first.status).toBe(401);
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('RATE_LIMITED');
  });
});
