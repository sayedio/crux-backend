import type { Express } from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Client,
  clearDatabase,
  createUser,
  loginAs,
  startTestApp,
  stopTestApp,
  TEST_PASSWORD,
} from '../../../../test/helpers';
import { doctorPayload, patientPayload, seedTaxonomies } from '../../../../test/factories';
import { AuditLogModel } from '../audit.model';
import { auditRepository } from '../audit.repository';

let app: Express;
let admin: Client;
let adminId: string;
let superAdmin: Client;

beforeAll(async () => {
  app = await startTestApp();
});
afterAll(stopTestApp);
beforeEach(async () => {
  await clearDatabase();
  await seedTaxonomies();
  const a = await loginAs(app, 'ADMIN');
  admin = a.client;
  adminId = String(a.user._id);
  superAdmin = (await loginAs(app, 'SUPER_ADMIN')).client;
});
afterEach(() => vi.restoreAllMocks());

const aUrl = (q = '') => `/api/v1/audit-logs${q}`;
const lastOf = async (action: string) => AuditLogModel.findOne({ action }).sort({ _id: -1 }).lean();

describe('what gets recorded', () => {
  it('sign-in and sign-out (with ip, user agent, request id)', async () => {
    const c = new Client(app);
    const user = await createUser({ role: 'VIEWER' });
    await c.login(user.email, user.password);
    await c.post('/api/v1/auth/logout');
    const login = await lastOf('auth.login');
    expect(login).toMatchObject({ summary: 'Signed in', entityType: 'USER' });
    expect(String(login?.actorId)).toBe(String(user._id));
    expect(login?.requestId).toBeTruthy();
    expect(await lastOf('auth.logout')).toMatchObject({ summary: 'Signed out' });
  });

  it('failed sign-in for an unknown and for a known account — never the password', async () => {
    const c = new Client(app);
    const user = await createUser();
    await c.login('ghost@example.com', 'Whatever-Pass-1234');
    await c.login(user.email, 'Wrong-Password-1234');
    const logs = await AuditLogModel.find({ action: 'auth.login_failed' }).sort({ _id: 1 }).lean();
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({ entityId: null, actorId: null });
    expect(logs[0]?.summary).toContain('ghost@example.com');
    expect(String(logs[1]?.entityId)).toBe(String(user._id));
    const everything = JSON.stringify(await AuditLogModel.find({}).lean());
    expect(everything).not.toContain('Whatever-Pass-1234');
    expect(everything).not.toContain('Wrong-Password-1234');
    expect(everything).not.toContain(TEST_PASSWORD);
    expect(everything).not.toContain('passwordHash');
  });

  it('doctor create/update (field diff)/delete', async () => {
    const created = (await admin.post('/api/v1/doctors', doctorPayload({ name: 'Arif Rahman' }))).body.data;
    expect(await lastOf('doctor.created')).toMatchObject({
      entityType: 'DOCTOR',
      entityCode: created.code,
      actorRole: 'ADMIN',
    });
    await admin.patch(`/api/v1/doctors/${created.id}`, {
      version: 0,
      hospital: 'Square Hospital',
      status: 'ON_LEAVE',
    });
    const updated = await lastOf('doctor.updated');
    expect(updated?.changes).toEqual([
      { field: 'hospital', from: 'City Hospital', to: 'Square Hospital' },
      { field: 'status', from: 'ACTIVE', to: 'ON_LEAVE' },
    ]);
    expect(updated?.summary).toBe(`Updated Dr. Arif Rahman (${created.code}): hospital, status`);
    await admin.delete(`/api/v1/doctors/${created.id}?version=1`);
    expect(await lastOf('doctor.deleted')).toMatchObject({
      summary: `Deleted Dr. Arif Rahman (${created.code})`,
    });
  });

  it('patient create (with doctor), update (notes redacted), assignment events, delete', async () => {
    const doctor = (await admin.post('/api/v1/doctors', doctorPayload({ name: 'Dina Hasan' }))).body.data;
    const patient = (
      await admin.post(
        '/api/v1/patients',
        patientPayload({ name: 'Jane Doe', notes: 'secret diagnosis', doctorIds: [doctor.id] }),
      )
    ).body.data;

    expect((await lastOf('patient.created'))?.summary).toBe(
      `Registered Jane Doe (${patient.code}), assigned to Dr. Dina Hasan`,
    );
    expect((await lastOf('assignment.created'))?.summary).toBe(
      `Added Jane Doe (${patient.code}) to Dr. Dina Hasan`,
    );

    await admin.patch(`/api/v1/patients/${patient.id}`, {
      version: 0,
      notes: 'even more secret',
      severity: 'HIGH',
      condition: 'migraine',
    });
    const updated = await lastOf('patient.updated');
    expect(updated?.changes).toEqual(
      expect.arrayContaining([
        { field: 'condition', from: 'asthma', to: 'migraine' },
        { field: 'severity', from: 'LOW', to: 'HIGH' },
        { field: 'notes', from: '[redacted]', to: '[redacted]' },
      ]),
    );
    expect(JSON.stringify(await AuditLogModel.find({}).lean())).not.toContain('secret');

    await admin.delete(`/api/v1/doctors/${doctor.id}/patients/${patient.id}`);
    expect((await lastOf('assignment.ended'))?.summary).toBe(
      `Removed Jane Doe (${patient.code}) from Dr. Dina Hasan`,
    );

    await admin.put(`/api/v1/doctors/${doctor.id}/patients/${patient.id}`);
    await admin.delete(`/api/v1/patients/${patient.id}?version=1`);
    expect((await lastOf('patient.deleted'))?.summary).toBe(
      `Deleted Jane Doe (${patient.code}) and ended 1 assignment`,
    );
    expect((await lastOf('assignment.ended'))?.summary).toContain('(patient deleted)');
  });

  it('taxonomy and user changes', async () => {
    await superAdmin.post('/api/v1/taxonomies', { type: 'CONDITION', key: 'vertigo', label: 'Vertigo' });
    expect(await lastOf('taxonomy.created')).toMatchObject({
      entityType: 'TAXONOMY',
      entityCode: 'vertigo',
      summary: 'Created condition "Vertigo"',
    });
    const created = await superAdmin.post('/api/v1/users', {
      name: 'New Viewer',
      email: 'new.viewer@example.com',
      password: 'Brand-New-Passw0rd!x',
      role: 'VIEWER',
    });
    expect(created.status).toBe(201);
    expect(await lastOf('user.created')).toMatchObject({ summary: 'Created user New Viewer (VIEWER)' });
    await superAdmin.patch(`/api/v1/users/${created.body.data.id}`, { role: 'ADMIN' });
    expect((await lastOf('user.updated'))?.changes).toEqual([{ field: 'role', from: 'VIEWER', to: 'ADMIN' }]);
    expect(JSON.stringify(await AuditLogModel.find({}).lean())).not.toContain('Brand-New-Passw0rd');
  });

  it('an audit write failure never fails the request', async () => {
    vi.spyOn(auditRepository, 'insert').mockRejectedValue(new Error('audit db down'));
    const res = await admin.post('/api/v1/doctors', doctorPayload());
    expect(res.status).toBe(201);
  });
});

describe('GET /audit-logs', () => {
  it('SUPER_ADMIN and ADMIN can read, VIEWER cannot, anonymous gets 401', async () => {
    const viewer = (await loginAs(app, 'VIEWER')).client;
    expect((await superAdmin.get(aUrl())).status).toBe(200);
    expect((await admin.get(aUrl())).status).toBe(200);
    expect((await viewer.get(aUrl())).status).toBe(403);
    expect((await new Client(app).get(aUrl())).status).toBe(401);
  });

  it('returns newest first with actor refs and the DTO shape', async () => {
    const d = (await admin.post('/api/v1/doctors', doctorPayload({ name: 'Shape Doctor' }))).body.data;
    const res = await admin.get(aUrl('?entityType=DOCTOR'));
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toEqual({
      id: expect.any(String),
      action: 'doctor.created',
      entityType: 'DOCTOR',
      entityId: d.id,
      entityCode: d.code,
      summary: `Added Dr. Shape Doctor (${d.code})`,
      actor: { id: adminId, name: 'Test ADMIN' },
      createdAt: expect.any(String),
    });
    expect(res.body.meta.cursor).toEqual({ limit: 30, hasNextPage: false, nextCursor: null });
  });

  it('filters by entityType, entityId and actorId', async () => {
    const d1 = (await admin.post('/api/v1/doctors', doctorPayload())).body.data;
    await admin.post('/api/v1/doctors', doctorPayload());
    await admin.post('/api/v1/patients', patientPayload());
    await admin.patch(`/api/v1/doctors/${d1.id}`, { version: 0, status: 'INACTIVE' });

    const entity = await admin.get(aUrl(`?entityType=DOCTOR&entityId=${d1.id}`));
    expect(entity.body.data.map((l: { action: string }) => l.action)).toEqual([
      'doctor.updated',
      'doctor.created',
    ]);
    expect((await admin.get(aUrl('?entityType=PATIENT'))).body.data).toHaveLength(1);
    const mine = await admin.get(aUrl(`?actorId=${adminId}&limit=100`));
    expect(mine.body.data.every((l: { actor: { id: string } }) => l.actor.id === adminId)).toBe(true);
    expect(mine.body.data.length).toBeGreaterThanOrEqual(4);
    expect((await admin.get(aUrl('?entityType=NOPE'))).status).toBe(422);
    expect((await admin.get(aUrl('?entityId=bad'))).status).toBe(422);
  });

  it('cursor pagination walks every entry exactly once', async () => {
    for (let i = 0; i < 5; i++) await admin.post('/api/v1/doctors', doctorPayload());
    const total = await AuditLogModel.countDocuments({});
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: {
        body: {
          data: { id: string }[];
          meta: { cursor: { hasNextPage: boolean; nextCursor: string | null } };
        };
      } = await admin.get(aUrl(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`));
      seen.push(...res.body.data.map((l) => l.id));
      cursor = res.body.meta.cursor.nextCursor;
      pages++;
      expect(res.body.meta.cursor.hasNextPage).toBe(cursor !== null);
    } while (cursor && pages < 20);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    expect([...seen].sort().reverse()).toEqual(seen); // strictly newest first
    expect((await admin.get(aUrl('?limit=101'))).status).toBe(422);
    expect((await admin.get(aUrl('?cursor=garbage'))).status).toBe(422);
  });

  it('is append-only: the TTL index exists with the configured retention', async () => {
    const indexes = await AuditLogModel.collection.indexes();
    const ttl = indexes.find((i) => i.name === 'ttl_created');
    expect(ttl?.expireAfterSeconds).toBe(365 * 86_400);
    expect(indexes.map((i) => i.name)).toEqual(expect.arrayContaining(['entity_history', 'actor_history']));
  });
});
