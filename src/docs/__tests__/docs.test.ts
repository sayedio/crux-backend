import type { Express } from 'express';
import type { Router } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modules } from '@/modules';
import { request, startTestApp, stopTestApp } from '../../../test/helpers';

let app: Express;
beforeAll(async () => {
  app = await startTestApp();
});
afterAll(stopTestApp);

type Doc = {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<
    string,
    Record<
      string,
      {
        parameters?: { name: string; in: string; required: boolean }[];
        responses: Record<string, unknown>;
        security: unknown[];
        requestBody?: unknown;
      }
    >
  >;
  components: { schemas: Record<string, unknown>; securitySchemes: Record<string, unknown> };
};
const getDoc = async (): Promise<Doc> => (await request(app).get('/api/docs/openapi.json')).body as Doc;

/** Every method+path actually registered on the module routers, in OpenAPI notation. */
function registeredRoutes(): string[] {
  const out: string[] = [];
  for (const { path: base, router } of modules) {
    for (const layer of (
      router as unknown as Router & {
        stack: { route?: { path: string; methods: Record<string, boolean> } }[];
      }
    ).stack) {
      if (!layer.route) continue;
      const full = `${base}${layer.route.path === '/' ? '' : layer.route.path}`.replace(/:(\w+)/g, '{$1}');
      for (const method of Object.keys(layer.route.methods)) out.push(`${method} ${full}`);
    }
  }
  return out.sort();
}

describe('OpenAPI document', () => {
  it('is served as OpenAPI 3.1 with the API title', async () => {
    const res = await request(app).get('/api/docs/openapi.json');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.info).toMatchObject({ title: 'Crux Doctor Tracker API', version: '1.0.0' });
    expect(res.body.servers).toEqual([{ url: '/api/v1' }]);
  });

  it('documents every route that is registered (and nothing that is not)', async () => {
    const doc = await getDoc();
    const documented = Object.entries(doc.paths)
      .flatMap(([path, methods]) => Object.keys(methods).map((m) => `${m} ${path}`))
      .filter((r) => !r.includes('/health/')) // health routers are mounted outside the module registry
      .sort();
    expect(documented).toEqual(registeredRoutes());
    expect(Object.values(doc.paths).flatMap((m) => Object.keys(m))).toHaveLength(41);
  });

  it('every $ref resolves and no schema leaks a $schema key', async () => {
    const doc = await getDoc();
    const json = JSON.stringify(doc);
    expect(json).not.toContain('"$schema"');
    const refs = [...json.matchAll(/#\/components\/schemas\/(\w+)/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(20);
    for (const name of new Set(refs)) expect(doc.components.schemas, name).toHaveProperty(name);
  });

  it('derives parameters and bodies from the real validation schemas', async () => {
    const doc = await getDoc();
    const list = doc.paths['/patients']!['get']!;
    const names = list.parameters!.map((p) => p.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'q',
        'condition',
        'severity',
        'careStatus',
        'doctorId',
        'unassigned',
        'ageMin',
        'ageMax',
        'sort',
        'page',
        'perPage',
      ]),
    );
    const byId = doc.paths['/doctors/{doctorId}']!['get']!;
    expect(byId.parameters).toEqual([
      expect.objectContaining({ name: 'doctorId', in: 'path', required: true }),
    ]);
    const del = doc.paths['/patients/{patientId}']!['delete']!;
    expect(del.parameters!.map((p) => [p.name, p.in, p.required])).toEqual([
      ['patientId', 'path', true],
      ['version', 'query', true],
    ]);
    const create = doc.paths['/patients']!['post']!.requestBody as {
      content: {
        'application/json': { schema: { properties: Record<string, unknown>; required: string[] } };
      };
    };
    const schema = create.content['application/json'].schema;
    expect(Object.keys(schema.properties)).toEqual(
      expect.arrayContaining(['name', 'dateOfBirth', 'doctorIds', 'condition']),
    );
    expect(schema.required).toEqual(
      expect.arrayContaining(['name', 'dateOfBirth', 'gender', 'phone', 'condition']),
    );
  });

  it('marks security correctly: public, GET (cookie|bearer), unsafe (cookie + CSRF)', async () => {
    const doc = await getDoc();
    expect(doc.paths['/auth/login']!['post']!.security).toEqual([]);
    expect(doc.paths['/doctors']!['get']!.security).toEqual([{ cookieAuth: [] }, { bearerAuth: [] }]);
    expect(doc.paths['/doctors']!['post']!.security).toEqual([{ cookieAuth: [], csrfToken: [] }]);
    expect(Object.keys(doc.components.securitySchemes)).toEqual(['cookieAuth', 'bearerAuth', 'csrfToken']);
  });

  it('documents the idempotent assign endpoint with both 200 and 201', async () => {
    const doc = await getDoc();
    const put = doc.paths['/doctors/{doctorId}/patients/{patientId}']!['put']!;
    expect(Object.keys(put.responses)).toEqual(expect.arrayContaining(['200', '201', '404', '422']));
  });
});

describe('API reference UI', () => {
  it('GET /api/docs serves the Scalar page with its own CSP', async () => {
    const res = await request(app).get('/api/docs');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toContain('Crux Doctor Tracker API');
    expect(res.text).toContain('/api/docs/openapi.json');
    expect(res.headers['content-security-policy']).toContain('cdn.jsdelivr.net');
  });

  it('the JSON API keeps the strict default CSP', async () => {
    const res = await request(app).get('/api/v1/health/live');
    expect(res.headers['content-security-policy']).not.toContain('cdn.jsdelivr.net');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });
});
