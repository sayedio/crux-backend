import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, clearDatabase, loginAs, request, startTestApp, stopTestApp } from '../../../../test/helpers';
import { doctorPayload, seedTaxonomies } from '../../../../test/factories';
import { DoctorModel } from '../doctor.model';

let app: Express;
let admin: Client;
let viewer: Client;

beforeAll(async () => {
  app = await startTestApp();
});
afterAll(stopTestApp);
beforeEach(async () => {
  await clearDatabase();
  await seedTaxonomies();
  admin = (await loginAs(app, 'ADMIN')).client;
  viewer = (await loginAs(app, 'VIEWER')).client;
});

const url = (p = '') => `/api/v1/doctors${p}`;
const create = async (overrides: Record<string, unknown> = {}) => {
  const res = await admin.post(url(), doctorPayload(overrides));
  expect(res.status).toBe(201);
  return res.body.data as { id: string; code: string; version: number; email: string };
};

describe('create / read', () => {
  it('creates a doctor: 201, Location, code DR-000001, ACTIVE, count 0, audit refs', async () => {
    const res = await admin.post(
      url(),
      doctorPayload({ email: 'ARIF@Clinic.test', phone: '+880 1712-345678' }),
    );
    expect(res.status).toBe(201);
    const d = res.body.data;
    expect(res.headers['location']).toBe(`/api/v1/doctors/${d.id}`);
    expect(d).toMatchObject({
      code: 'DR-000001',
      email: 'arif@clinic.test',
      phone: '+8801712345678',
      status: 'ACTIVE',
      activePatientCount: 0,
      version: 0,
      specialization: { key: 'cardiology', label: 'Cardiology' },
    });
    expect(d.createdBy).toMatchObject({ name: 'Test ADMIN' });
    expect(JSON.stringify(d)).not.toContain('searchTokens');
    expect((await create()).code).toBe('DR-000002');
  });

  it('gets by id; unknown → 404 DOCTOR_NOT_FOUND; malformed → 422', async () => {
    const { id } = await create();
    expect((await viewer.get(url(`/${id}`))).body.data.id).toBe(id);
    expect((await admin.get(url('/aaaaaaaaaaaaaaaaaaaaaaaa'))).body.error.code).toBe('DOCTOR_NOT_FOUND');
    expect((await admin.get(url('/xyz'))).status).toBe(422);
  });

  it('validation: bad email/phone/spec, unknown & mass-assignment keys → 422 with field details', async () => {
    const res = await admin.post(url(), {
      name: 'A',
      email: 'nope',
      phone: '0171',
      specialization: 'x',
      hospital: '',
      activePatientCount: 50,
    });
    expect(res.status).toBe(422);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(
      expect.arrayContaining(['name', 'email', 'phone', 'specialization', 'hospital', 'activePatientCount']),
    );
  });

  it('unknown or inactive specialization → 422 INVALID_TAXONOMY_VALUE', async () => {
    const unknown = await admin.post(url(), doctorPayload({ specialization: 'astrology' }));
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('INVALID_TAXONOMY_VALUE');
    expect(unknown.body.error.details[0].field).toBe('specialization');
    await admin.patch(
      `/api/v1/taxonomies/${(await admin.get('/api/v1/taxonomies?type=SPECIALIZATION')).body.data.find((t: { key: string }) => t.key === 'urology').id}`,
      { isActive: false },
    );
    const inactive = await admin.post(url(), doctorPayload({ specialization: 'urology' }));
    expect(inactive.body.error.code).toBe('INVALID_TAXONOMY_VALUE');
  });

  it('duplicate email → 409 DOCTOR_EMAIL_TAKEN (case-insensitive); reusable after delete', async () => {
    const first = await create({ email: 'same@clinic.test' });
    const dup = await admin.post(url(), doctorPayload({ email: 'SAME@clinic.test' }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DOCTOR_EMAIL_TAKEN');
    expect(dup.body.error.details[0].field).toBe('email');
    expect((await admin.delete(url(`/${first.id}?version=0`))).status).toBe(200);
    expect((await admin.post(url(), doctorPayload({ email: 'same@clinic.test' }))).status).toBe(201);
  });
});

describe('update (optimistic concurrency)', () => {
  it('updates fields, bumps version, keeps omitted fields (status stays)', async () => {
    const d = await create({ status: 'ON_LEAVE' });
    const res = await admin.patch(url(`/${d.id}`), { hospital: 'Green Life Hospital', version: 0 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ hospital: 'Green Life Hospital', status: 'ON_LEAVE', version: 1 });
    expect(res.body.data.code).toBe(d.code);
  });

  it('stale version → 409 VERSION_CONFLICT; missing version or no change → 422', async () => {
    const d = await create();
    await admin.patch(url(`/${d.id}`), { name: 'Renamed Doctor', version: 0 });
    const stale = await admin.patch(url(`/${d.id}`), { name: 'Other Name', version: 0 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect((await admin.patch(url(`/${d.id}`), { name: 'No Version' })).status).toBe(422);
    expect((await admin.patch(url(`/${d.id}`), { version: 1 })).status).toBe(422);
    expect(
      (await admin.patch(url('/aaaaaaaaaaaaaaaaaaaaaaaa'), { name: 'Ghost Doctor', version: 0 })).status,
    ).toBe(404);
  });

  it('changing to an email used by another doctor → 409; own email is fine', async () => {
    await create({ email: 'taken@clinic.test' });
    const d = await create();
    const clash = await admin.patch(url(`/${d.id}`), { email: 'taken@clinic.test', version: 0 });
    expect(clash.body.error.code).toBe('DOCTOR_EMAIL_TAKEN');
    const same = await admin.patch(url(`/${d.id}`), { email: d.email, version: 0 });
    expect(same.status).toBe(200);
  });

  it('search tokens follow edits (new name is searchable, old name is not)', async () => {
    const d = await create({ name: 'Zubair Khan' });
    await admin.patch(url(`/${d.id}`), { name: 'Mahmud Hasan', version: 0 });
    expect((await admin.get(url('?q=mahm'))).body.data).toHaveLength(1);
    expect((await admin.get(url('?q=zubair'))).body.data).toHaveLength(0);
  });
});

describe('delete (soft)', () => {
  it('soft-deletes with version; hidden afterwards; row stays in the collection', async () => {
    const d = await create();
    expect((await admin.delete(url(`/${d.id}?version=3`))).body.error.code).toBe('VERSION_CONFLICT');
    expect((await admin.delete(url(`/${d.id}`))).status).toBe(422); // version required
    const ok = await admin.delete(url(`/${d.id}?version=0`));
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ success: true, message: 'Doctor deleted' });
    expect(ok.body.data).toBeUndefined();
    expect((await admin.get(url(`/${d.id}`))).status).toBe(404);
    expect((await admin.get(url())).body.meta.pagination.total).toBe(0);
    const raw = await DoctorModel.findOne({ _id: d.id }).setOptions({ withDeleted: true }).lean();
    expect(raw?.isDeleted).toBe(true);
    expect(raw?.deletedBy).toBeTruthy();
  });

  it('blocked while the doctor has active patients → 409 DOCTOR_HAS_ACTIVE_PATIENTS', async () => {
    const d = await create();
    await DoctorModel.updateOne({ _id: d.id }, { activePatientCount: 2 });
    const res = await admin.delete(url(`/${d.id}?version=0`));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DOCTOR_HAS_ACTIVE_PATIENTS');
  });
});

describe('list: search, filters, sort, pagination', () => {
  beforeEach(async () => {
    const rows: Record<string, unknown>[] = [
      {
        name: 'Arif Rahman',
        specialization: 'cardiology',
        hospital: 'City Hospital',
        email: 'arif@x.test',
        phone: '+8801711111111',
      },
      {
        name: 'Jane Smith',
        specialization: 'neurology',
        hospital: 'city  hospital',
        email: 'jane@x.test',
        phone: '+14155550101',
      },
      {
        name: 'María José',
        specialization: 'cardiology',
        hospital: 'Green Life',
        email: 'maria@x.test',
        phone: '+34911222333',
        status: 'ON_LEAVE',
      },
      {
        name: 'Omar Faruk',
        specialization: 'oncology',
        hospital: 'Green Life',
        email: 'omar@x.test',
        phone: '+8801722222222',
        status: 'INACTIVE',
      },
      {
        name: 'John Smithson',
        specialization: 'neurology',
        hospital: 'Apollo',
        email: 'john@x.test',
        phone: '+8801733333333',
      },
    ];
    for (const r of rows) await create(r);
  });

  const names = (res: { body: { data: { name: string }[] } }) => res.body.data.map((d) => d.name).sort();

  it('search: any name word prefix, case/accent-insensitive, email, phone, code', async () => {
    expect(names(await admin.get(url('?q=smi')))).toEqual(['Jane Smith', 'John Smithson']);
    expect(names(await admin.get(url('?q=RAH')))).toEqual(['Arif Rahman']);
    expect(names(await admin.get(url('?q=maria jose')))).toEqual(['María José']);
    expect(names(await admin.get(url('?q=omar@x')))).toEqual(['Omar Faruk']);
    expect(names(await admin.get(url('?q=01733333333')))).toEqual(['John Smithson']); // local format (leading 0)
    expect(names(await admin.get(url('?q=8801733')))).toEqual(['John Smithson']);
    expect(names(await admin.get(url('?q=DR-000002')))).toEqual(['Jane Smith']);
    expect(names(await admin.get(url('?q=dr3')))).toEqual(['María José']);
    expect(names(await admin.get(url('?q=green')))).toEqual(['María José', 'Omar Faruk']); // hospital words
  });

  it('search treats regex characters literally (no injection / ReDoS)', async () => {
    const res = await admin.get(url('?q=.*'));
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(0);
    expect((await admin.get(url('?q=(a%2B)%2B%24'))).status).toBe(200);
  });

  it('filters: specialization (CSV), status, hospital key (spelling-insensitive), combined', async () => {
    expect(names(await admin.get(url('?specialization=cardiology,oncology')))).toEqual([
      'Arif Rahman',
      'María José',
      'Omar Faruk',
    ]);
    expect(names(await admin.get(url('?status=ON_LEAVE,INACTIVE')))).toEqual(['María José', 'Omar Faruk']);
    expect(names(await admin.get(url('?hospital=city-hospital')))).toEqual(['Arif Rahman', 'Jane Smith']);
    expect(names(await admin.get(url('?specialization=cardiology&status=ACTIVE')))).toEqual(['Arif Rahman']);
    expect((await admin.get(url('?specialization=Bad Key'))).status).toBe(422);
    expect((await admin.get(url('?status=NOPE'))).status).toBe(422);
  });

  it('date filters on createdAt (date-only bounds are whole UTC days, instants are exact)', async () => {
    const all = await DoctorModel.find({}).sort({ _id: 1 }).lean();
    const raw = DoctorModel.collection;
    await raw.updateOne({ _id: all[0]!._id }, { $set: { createdAt: new Date('2026-01-10T12:00:00Z') } });
    await raw.updateOne({ _id: all[1]!._id }, { $set: { createdAt: new Date('2026-02-20T23:30:00Z') } });
    await raw.updateMany(
      { _id: { $in: all.slice(2).map((d) => d._id) } },
      { $set: { createdAt: new Date('2026-06-01T00:00:00Z') } },
    );
    expect(names(await admin.get(url('?createdFrom=2026-01-01&createdTo=2026-02-20')))).toEqual([
      'Arif Rahman',
      'Jane Smith',
    ]);
    expect(
      names(await admin.get(url('?createdFrom=2026-02-01T00:00:00Z&createdTo=2026-02-20T23:00:00Z'))),
    ).toEqual([]);
    expect(names(await admin.get(url('?createdTo=2026-01-31')))).toEqual(['Arif Rahman']);
    expect((await admin.get(url('?createdFrom=2026-03-01&createdTo=2026-01-01'))).status).toBe(422);
  });

  it('patient-count filters and sorting', async () => {
    const docs = await DoctorModel.find({}).sort({ _id: 1 }).lean();
    const counts = [5, 0, 12, 1, 7];
    for (const [i, d] of docs.entries())
      await DoctorModel.updateOne({ _id: d._id }, { activePatientCount: counts[i] });
    expect(names(await admin.get(url('?minPatients=5&maxPatients=7')))).toEqual([
      'Arif Rahman',
      'John Smithson',
    ]);
    expect(
      (await admin.get(url('?sort=-activePatientCount'))).body.data.map(
        (d: { activePatientCount: number }) => d.activePatientCount,
      ),
    ).toEqual([12, 7, 5, 1, 0]);
    expect((await admin.get(url('?sort=name'))).body.data.map((d: { name: string }) => d.name)).toEqual([
      'Arif Rahman',
      'Jane Smith',
      'John Smithson',
      'María José',
      'Omar Faruk',
    ]);
    expect((await admin.get(url('?sort=-name'))).body.data[0].name).toBe('Omar Faruk');
    expect((await admin.get(url('?sort=createdAt'))).body.data[0].name).toBe('Arif Rahman');
    expect((await admin.get(url('?sort=-createdAt'))).body.data[0].name).toBe('John Smithson');
    expect((await admin.get(url('?sort=password'))).status).toBe(422);
    expect((await admin.get(url('?minPatients=9&maxPatients=2'))).status).toBe(422);
  });

  it('pagination: meta, stable order, beyond last page → empty with correct meta', async () => {
    const p1 = await admin.get(url('?perPage=2&page=1'));
    const p2 = await admin.get(url('?perPage=2&page=2'));
    const p3 = await admin.get(url('?perPage=2&page=3'));
    expect(p1.body.meta.pagination).toEqual({
      page: 1,
      perPage: 2,
      total: 5,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: false,
    });
    expect(p3.body.meta.pagination).toMatchObject({ hasNextPage: false, hasPrevPage: true });
    const ids = [...p1.body.data, ...p2.body.data, ...p3.body.data].map((d: { id: string }) => d.id);
    expect(new Set(ids).size).toBe(5);
    const beyond = await admin.get(url('?perPage=2&page=9'));
    expect(beyond.status).toBe(200);
    expect(beyond.body.data).toEqual([]);
    expect(beyond.body.meta.pagination.total).toBe(5);
    expect((await admin.get(url('?perPage=101'))).status).toBe(422);
    expect((await admin.get(url('?page=0'))).status).toBe(422);
  });

  it('list items carry only list fields', async () => {
    const item = (await admin.get(url('?perPage=1'))).body.data[0];
    expect(Object.keys(item).sort()).toEqual(
      [
        'activePatientCount',
        'code',
        'createdAt',
        'email',
        'hospital',
        'id',
        'name',
        'phone',
        'specialization',
        'status',
      ].sort(),
    );
  });

  it('facets: counts per specialization/hospital/status; options: name-sorted, no INACTIVE', async () => {
    const f = (await viewer.get(url('/facets'))).body.data;
    expect(f.specializations).toEqual([
      { key: 'cardiology', label: 'Cardiology', count: 2 },
      { key: 'neurology', label: 'Neurology', count: 2 },
      { key: 'oncology', label: 'Oncology', count: 1 },
    ]);
    expect(f.hospitals.find((h: { key: string }) => h.key === 'city-hospital')).toMatchObject({
      count: 2,
      label: 'City Hospital',
    });
    expect(f.statuses).toEqual(
      expect.arrayContaining([
        { key: 'ACTIVE', count: 3 },
        { key: 'ON_LEAVE', count: 1 },
        { key: 'INACTIVE', count: 1 },
      ]),
    );
    const opts = (await viewer.get(url('/options?limit=3'))).body.data;
    expect(opts).toHaveLength(3);
    expect(opts.map((o: { name: string }) => o.name)).toEqual(['Arif Rahman', 'Jane Smith', 'John Smithson']);
    expect((await viewer.get(url('/options?q=omar'))).body.data).toHaveLength(0); // INACTIVE excluded
    expect((await viewer.get(url('/options?limit=21'))).status).toBe(422);
  });
});

describe('access control', () => {
  it('401 without a session', async () => {
    const anon = new Client(app);
    await anon.get('/api/v1/auth/csrf'); // valid CSRF cookie, but no session
    for (const call of [
      () => anon.get(url()),
      () => anon.post(url(), doctorPayload()),
      () => anon.get(url('/facets')),
      () => anon.get(url('/options')),
      () => anon.patch(url('/aaaaaaaaaaaaaaaaaaaaaaaa'), { name: 'Ghost Doctor', version: 0 }),
      () => anon.delete(url('/aaaaaaaaaaaaaaaaaaaaaaaa?version=0')),
    ]) {
      expect((await call()).status).toBe(401);
    }
    expect((await request(app).get(url())).status).toBe(401);
  });

  it('VIEWER can read but gets 403 on create/update/delete', async () => {
    const d = await create();
    expect((await viewer.get(url())).status).toBe(200);
    expect((await viewer.get(url(`/${d.id}`))).status).toBe(200);
    expect((await viewer.post(url(), doctorPayload())).status).toBe(403);
    expect((await viewer.patch(url(`/${d.id}`), { name: 'Hacked Name', version: 0 })).status).toBe(403);
    expect((await viewer.delete(url(`/${d.id}?version=0`))).status).toBe(403);
  });

  it('every mutation needs a CSRF token', async () => {
    const res = await admin.call('post', url(), { body: doctorPayload(), csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });
});
