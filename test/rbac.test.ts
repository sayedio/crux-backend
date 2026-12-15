import type { Express, Router } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modules } from '@/modules';
import type { Role } from '@/shared';
import { Client, clearDatabase, loginAs, startTestApp, stopTestApp } from './helpers';

const ID = '64b7f0f0f0f0f0f0f0f0f0f0';
const ALL: Role[] = ['SUPER_ADMIN', 'ADMIN', 'VIEWER'];
const WRITERS: Role[] = ['SUPER_ADMIN', 'ADMIN'];
const SUPER: Role[] = ['SUPER_ADMIN'];

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
/** [method, path template, roles that may call it]. Authorization runs before validation, so allowed roles see 4xx != 401/403. */
const MATRIX: [Method, string, Role[]][] = [
  ['get', '/doctors', ALL],
  ['get', '/doctors/facets', ALL],
  ['get', '/doctors/options', ALL],
  ['post', '/doctors', WRITERS],
  ['get', '/doctors/:doctorId', ALL],
  ['patch', '/doctors/:doctorId', WRITERS],
  ['delete', '/doctors/:doctorId', WRITERS],
  ['get', '/doctors/:doctorId/patients', ALL],
  ['post', '/doctors/:doctorId/patients', WRITERS],
  ['put', '/doctors/:doctorId/patients/:patientId', WRITERS],
  ['delete', '/doctors/:doctorId/patients/:patientId', WRITERS],
  ['get', '/patients', ALL],
  ['get', '/patients/options', ALL],
  ['post', '/patients', WRITERS],
  ['get', '/patients/:patientId', ALL],
  ['get', '/patients/:patientId/assignments', ALL],
  ['patch', '/patients/:patientId', WRITERS],
  ['delete', '/patients/:patientId', WRITERS],
  ['get', '/analytics/summary', ALL],
  ['get', '/analytics/trends', ALL],
  ['get', '/analytics/patients-per-doctor', ALL],
  ['get', '/analytics/distribution', ALL],
  ['get', '/taxonomies', ALL],
  ['post', '/taxonomies', WRITERS],
  ['patch', '/taxonomies/:taxonomyId', WRITERS],
  ['delete', '/taxonomies/:taxonomyId', WRITERS],
  ['get', '/audit-logs', WRITERS],
  ['get', '/users', SUPER],
  ['post', '/users', SUPER],
  ['get', '/users/:userId', SUPER],
  ['patch', '/users/:userId', SUPER],
  ['post', '/users/:userId/password', SUPER],
];

const url = (template: string): string => `/api/v1${template.replace(/:\w+/g, ID)}`;

let app: Express;
const clients = {} as Record<Role, Client>;

beforeAll(async () => {
  app = await startTestApp();
  await clearDatabase();
  for (const role of ALL) clients[role] = (await loginAs(app, role)).client;
});
afterAll(stopTestApp);

describe('RBAC matrix', () => {
  it('covers every registered non-auth route', () => {
    const registered: string[] = [];
    for (const { path: base, router } of modules) {
      if (base === '/auth') continue;
      for (const layer of (
        router as unknown as Router & {
          stack: { route?: { path: string; methods: Record<string, boolean> } }[];
        }
      ).stack) {
        if (!layer.route) continue;
        const full = `${base}${layer.route.path === '/' ? '' : layer.route.path}`;
        for (const m of Object.keys(layer.route.methods)) registered.push(`${m} ${full}`);
      }
    }
    const covered = MATRIX.map(([m, p]) => `${m} ${p}`);
    expect(covered.sort()).toEqual(registered.sort());
  });

  describe.each(MATRIX)('%s %s', (method, template, allowed) => {
    it('rejects anonymous callers with 401', async () => {
      // Anonymous browsers hold a CSRF cookie too; without it unsafe methods are rejected earlier (403 CSRF_INVALID).
      const anonymous = new Client(app);
      await anonymous.call('get', '/api/v1/auth/csrf');
      const res = await anonymous.call(method, url(template));
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ success: false, error: { code: 'AUTH_REQUIRED' } });
    });

    for (const role of ALL) {
      const ok = allowed.includes(role);
      it(`${ok ? 'lets' : 'blocks'} ${role}`, async () => {
        const res = await clients[role].call(method, url(template));
        if (ok) {
          expect([401, 403]).not.toContain(res.status);
        } else {
          expect(res.status).toBe(403);
          expect(res.body).toMatchObject({ success: false, error: { code: 'FORBIDDEN' } });
        }
      });
    }
  });
});

describe('CSRF', () => {
  it('rejects an unsafe request from a signed-in client that omits the CSRF header', async () => {
    const res = await clients.ADMIN.call('post', '/api/v1/doctors', { body: {}, csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });
});
