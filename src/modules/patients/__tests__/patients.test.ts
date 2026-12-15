import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, clearDatabase, loginAs, startTestApp, stopTestApp } from '../../../../test/helpers';
import { doctorPayload, patientPayload, seedTaxonomies } from '../../../../test/factories';
import { expectCounterInvariants } from '../../../../test/invariants';
import { AssignmentModel } from '../../assignments/assignment.model';
import { DoctorModel } from '../../doctors/doctor.model';
import { PatientModel } from '../patient.model';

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

const pUrl = (p = '') => `/api/v1/patients${p}`;
const dUrl = (p = '') => `/api/v1/doctors${p}`;

interface Created {
  id: string;
  code: string;
  version: number;
  [k: string]: unknown;
}
const createDoctor = async (overrides: Record<string, unknown> = {}): Promise<Created> => {
  const res = await admin.post(dUrl(), doctorPayload(overrides));
  expect(res.status).toBe(201);
  return res.body.data;
};
const createPatient = async (overrides: Record<string, unknown> = {}): Promise<Created> => {
  const res = await admin.post(pUrl(), patientPayload(overrides));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data;
};
const names = (res: { body: { data: { name: string }[] } }) => res.body.data.map((p) => p.name);
const dobYearsAgo = (years: number, extraDays = 0): string => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() + extraDays))
    .toISOString()
    .slice(0, 10);
};

describe('create / read', () => {
  it('creates a patient: 201, Location, PT-000001, defaults, age, audit refs, no internal fields', async () => {
    const res = await admin.post(pUrl(), patientPayload({ dateOfBirth: dobYearsAgo(34), email: 'P@X.test' }));
    expect(res.status).toBe(201);
    const p = res.body.data;
    expect(res.headers['location']).toBe(`/api/v1/patients/${p.id}`);
    expect(p).toMatchObject({
      code: 'PT-000001',
      age: 34,
      severity: 'LOW',
      careStatus: 'OUTPATIENT',
      email: 'p@x.test',
      bloodGroup: null,
      address: null,
      dischargedAt: null,
      notes: null,
      doctors: [],
      activeDoctorCount: 0,
      version: 0,
      condition: { key: 'asthma', label: 'Asthma' },
    });
    expect(p.intakeDate).toBe(new Date().toISOString().slice(0, 10));
    expect(p.createdBy).toMatchObject({ name: 'Test ADMIN' });
    for (const hidden of ['searchTokens', 'nameSortKey', 'isDeleted'])
      expect(JSON.stringify(p)).not.toContain(hidden);
    expect((await createPatient()).code).toBe('PT-000002');
  });

  it('gets by id (viewer allowed); unknown → 404 PATIENT_NOT_FOUND; malformed → 422', async () => {
    const { id } = await createPatient();
    expect((await viewer.get(pUrl(`/${id}`))).body.data.id).toBe(id);
    expect((await admin.get(pUrl('/aaaaaaaaaaaaaaaaaaaaaaaa'))).body.error.code).toBe('PATIENT_NOT_FOUND');
    expect((await admin.get(pUrl('/nope'))).status).toBe(422);
  });

  it('validation: bad fields, unknown condition, mass assignment of counters → 422', async () => {
    const bad = await admin.post(
      pUrl(),
      patientPayload({ name: 'A', phone: '123', gender: 'X', dateOfBirth: '2999-01-01', email: 'nope' }),
    );
    expect(bad.status).toBe(422);
    const fields = (bad.body.error.details as { field: string }[]).map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'phone', 'gender', 'dateOfBirth', 'email']));

    const unknown = await admin.post(pUrl(), patientPayload({ condition: 'made-up' }));
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('INVALID_TAXONOMY_VALUE');

    for (const extra of [
      { activeDoctorCount: 5 },
      { doctorIdz: [] },
      { isDeleted: true },
      { code: 'PT-9' },
    ]) {
      expect((await admin.post(pUrl(), patientPayload(extra))).status).toBe(422);
    }
  });

  it('discharge rules on create', async () => {
    const missing = await admin.post(pUrl(), patientPayload({ careStatus: 'DISCHARGED' }));
    expect(missing.status).toBe(422);
    const notDischarged = await admin.post(
      pUrl(),
      patientPayload({ careStatus: 'ADMITTED', dischargedAt: '2024-01-01' }),
    );
    expect(notDischarged.status).toBe(422);
    const before = await admin.post(
      pUrl(),
      patientPayload({ careStatus: 'DISCHARGED', intakeDate: '2024-03-01', dischargedAt: '2024-02-01' }),
    );
    expect(before.status).toBe(422);
    const ok = await admin.post(
      pUrl(),
      patientPayload({ careStatus: 'DISCHARGED', intakeDate: '2024-03-01', dischargedAt: '2024-03-10' }),
    );
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ careStatus: 'DISCHARGED', dischargedAt: '2024-03-10' });
  });

  it('viewer cannot create; unauthenticated is rejected', async () => {
    expect((await viewer.post(pUrl(), patientPayload())).status).toBe(403);
    const anon = new Client(app);
    await anon.get('/api/v1/auth/csrf');
    expect((await anon.post(pUrl(), patientPayload())).status).toBe(401);
  });
});

describe('create with doctors', () => {
  it('links doctors atomically: counters, summaries, assignment rows, de-duplicated ids', async () => {
    const d1 = await createDoctor();
    const d2 = await createDoctor({ specialization: 'neurology' });
    const res = await admin.post(pUrl(), patientPayload({ doctorIds: [d1.id, d2.id, d1.id] }));
    expect(res.status).toBe(201);
    expect(res.body.data.activeDoctorCount).toBe(2);
    expect(res.body.data.doctors.map((d: { id: string }) => d.id).sort()).toEqual([d1.id, d2.id].sort());
    expect(res.body.data.doctors[0]).toHaveProperty('specialization.label');
    expect((await admin.get(dUrl(`/${d1.id}`))).body.data.activePatientCount).toBe(1);
    expect(await AssignmentModel.countDocuments({ status: 'ACTIVE' })).toBe(2);
    await expectCounterInvariants();
  });

  it('unknown doctor → 404 and NOTHING is persisted (rollback)', async () => {
    const d1 = await createDoctor();
    const res = await admin.post(pUrl(), patientPayload({ doctorIds: [d1.id, 'aaaaaaaaaaaaaaaaaaaaaaaa'] }));
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('DOCTOR_NOT_FOUND');
    expect(await PatientModel.countDocuments({})).toBe(0);
    expect(await AssignmentModel.countDocuments({})).toBe(0);
    expect((await admin.get(dUrl(`/${d1.id}`))).body.data.activePatientCount).toBe(0);
  });

  it('more than 10 doctorIds → 422', async () => {
    const ids = Array.from({ length: 11 }, (_, i) =>
      `aaaaaaaaaaaaaaaaaaaaaaa${(i % 10).toString()}`.slice(0, 24),
    );
    expect((await admin.post(pUrl(), patientPayload({ doctorIds: ids }))).status).toBe(422);
  });

  it('POST /doctors/:id/patients creates and assigns in one step', async () => {
    const d = await createDoctor();
    const res = await admin.post(dUrl(`/${d.id}/patients`), patientPayload());
    expect(res.status).toBe(201);
    expect(res.body.data.doctors).toHaveLength(1);
    expect(res.body.data.doctors[0].id).toBe(d.id);
    expect((await admin.get(dUrl(`/${d.id}`))).body.data.activePatientCount).toBe(1);
    expect((await admin.post(dUrl('/aaaaaaaaaaaaaaaaaaaaaaaa/patients'), patientPayload())).status).toBe(404);
    expect(await PatientModel.countDocuments({})).toBe(1);
    await expectCounterInvariants();
  });
});

describe('update', () => {
  it('patches fields and bumps version; stale version → 409 VERSION_CONFLICT', async () => {
    const p = await createPatient();
    const res = await admin.patch(pUrl(`/${p.id}`), {
      version: 0,
      severity: 'HIGH',
      notes: 'Needs follow-up',
      address: { city: 'Dhaka' },
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      severity: 'HIGH',
      notes: 'Needs follow-up',
      address: { city: 'Dhaka' },
      version: 1,
    });
    const stale = await admin.patch(pUrl(`/${p.id}`), { version: 0, severity: 'LOW' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('empty change set, unknown keys and protected fields → 422', async () => {
    const p = await createPatient();
    expect((await admin.patch(pUrl(`/${p.id}`), { version: 0 })).status).toBe(422);
    expect((await admin.patch(pUrl(`/${p.id}`), { version: 0, activeDoctorCount: 3 })).status).toBe(422);
    expect((await admin.patch(pUrl(`/${p.id}`), { version: 0, doctorIds: [] })).status).toBe(422);
  });

  it('discharge workflow: requires a date, clears it when leaving DISCHARGED', async () => {
    const p = await createPatient({ careStatus: 'ADMITTED', intakeDate: '2024-01-10' });
    const noDate = await admin.patch(pUrl(`/${p.id}`), { version: 0, careStatus: 'DISCHARGED' });
    expect(noDate.status).toBe(422);
    const early = await admin.patch(pUrl(`/${p.id}`), {
      version: 0,
      careStatus: 'DISCHARGED',
      dischargedAt: '2024-01-01',
    });
    expect(early.status).toBe(422);
    const ok = await admin.patch(pUrl(`/${p.id}`), {
      version: 0,
      careStatus: 'DISCHARGED',
      dischargedAt: '2024-01-20',
    });
    expect(ok.body.data).toMatchObject({ careStatus: 'DISCHARGED', dischargedAt: '2024-01-20', version: 1 });
    const back = await admin.patch(pUrl(`/${p.id}`), { version: 1, careStatus: 'OUTPATIENT' });
    expect(back.body.data).toMatchObject({ careStatus: 'OUTPATIENT', dischargedAt: null });
    const lone = await admin.patch(pUrl(`/${p.id}`), { version: 2, dischargedAt: '2024-02-01' });
    expect(lone.status).toBe(422);
  });

  it('renaming re-indexes search; unknown condition → 422; viewer → 403; unknown id → 404', async () => {
    const p = await createPatient({ name: 'Old Person' });
    await admin.patch(pUrl(`/${p.id}`), { version: 0, name: 'Zaynab Karim' });
    expect(names(await admin.get(pUrl('?q=zaynab')))).toEqual(['Zaynab Karim']);
    expect(names(await admin.get(pUrl('?q=old')))).toEqual([]);
    expect((await admin.patch(pUrl(`/${p.id}`), { version: 1, condition: 'nope' })).body.error.code).toBe(
      'INVALID_TAXONOMY_VALUE',
    );
    expect((await viewer.patch(pUrl(`/${p.id}`), { version: 1, severity: 'LOW' })).status).toBe(403);
    expect(
      (await admin.patch(pUrl('/aaaaaaaaaaaaaaaaaaaaaaaa'), { version: 0, severity: 'LOW' })).status,
    ).toBe(404);
  });
});

describe('delete', () => {
  it('soft-deletes, ends every assignment and fixes all doctor counters', async () => {
    const d1 = await createDoctor();
    const d2 = await createDoctor();
    const p = await createPatient({ doctorIds: [d1.id, d2.id] });
    const keep = await createPatient({ doctorIds: [d1.id] });

    expect((await admin.delete(pUrl(`/${p.id}`))).status).toBe(422); // version required
    const res = await admin.delete(pUrl(`/${p.id}?version=0`));
    expect(res.status).toBe(200);

    expect((await admin.get(pUrl(`/${p.id}`))).status).toBe(404);
    expect(names(await admin.get(pUrl()))).toHaveLength(1);
    expect((await admin.get(dUrl(`/${d1.id}`))).body.data.activePatientCount).toBe(1);
    expect((await admin.get(dUrl(`/${d2.id}`))).body.data.activePatientCount).toBe(0);
    const ended = await AssignmentModel.find({ patientId: p.id }).lean();
    expect(ended).toHaveLength(2);
    expect(ended.every((a) => a.status === 'ENDED' && a.endReason === 'PATIENT_DELETED')).toBe(true);
    expect((await admin.get(dUrl(`/${d1.id}/patients`))).body.data.map((x: { id: string }) => x.id)).toEqual([
      keep.id,
    ]);
    await expectCounterInvariants();
  });

  it('stale version → 409 and nothing changes; second delete → 404; viewer → 403', async () => {
    const d = await createDoctor();
    const p = await createPatient({ doctorIds: [d.id] });
    await admin.patch(pUrl(`/${p.id}`), { version: 0, severity: 'HIGH' });
    expect((await admin.delete(pUrl(`/${p.id}?version=0`))).status).toBe(409);
    expect((await admin.get(dUrl(`/${d.id}`))).body.data.activePatientCount).toBe(1);
    expect((await viewer.delete(pUrl(`/${p.id}?version=1`))).status).toBe(403);
    expect((await admin.delete(pUrl(`/${p.id}?version=1`))).status).toBe(200);
    expect((await admin.delete(pUrl(`/${p.id}?version=2`))).status).toBe(404);
    await expectCounterInvariants();
  });

  it('a doctor with patients cannot be deleted until those patients are gone', async () => {
    const d = await createDoctor();
    const p = await createPatient({ doctorIds: [d.id] });
    expect((await admin.delete(dUrl(`/${d.id}?version=0`))).body.error.code).toBe(
      'DOCTOR_HAS_ACTIVE_PATIENTS',
    );
    await admin.delete(pUrl(`/${p.id}?version=0`));
    expect((await admin.delete(dUrl(`/${d.id}?version=0`))).status).toBe(200);
  });
});

describe('list: search, filters, sort, pagination', () => {
  async function seed() {
    const d1 = await createDoctor({ name: 'Doctor Alpha' });
    const d2 = await createDoctor({ name: 'Doctor Beta' });
    await createPatient({
      name: 'Amina Rahman',
      gender: 'FEMALE',
      condition: 'asthma',
      severity: 'LOW',
      careStatus: 'OUTPATIENT',
      dateOfBirth: dobYearsAgo(10),
      intakeDate: '2024-01-10',
      email: 'amina@x.test',
      phone: '+8801711000001',
      doctorIds: [d1.id],
    });
    await createPatient({
      name: 'Bilal Hossain',
      gender: 'MALE',
      condition: 'type-2-diabetes',
      severity: 'HIGH',
      careStatus: 'ADMITTED',
      dateOfBirth: dobYearsAgo(30),
      intakeDate: '2024-02-10',
      phone: '+8801711000002',
      doctorIds: [d1.id, d2.id],
    });
    await createPatient({
      name: 'Çağla Demir',
      gender: 'FEMALE',
      condition: 'type-2-diabetes',
      severity: 'CRITICAL',
      careStatus: 'ADMITTED',
      dateOfBirth: dobYearsAgo(40),
      intakeDate: '2024-03-10',
      phone: '+8801711000003',
    });
    await createPatient({
      name: 'Dawood Khan',
      gender: 'OTHER',
      condition: 'asthma',
      severity: 'MODERATE',
      careStatus: 'DISCHARGED',
      dischargedAt: '2024-04-20',
      dateOfBirth: dobYearsAgo(65),
      intakeDate: '2024-04-10',
      phone: '+8801711000004',
    });
    return { d1, d2 };
  }

  it('default sort is newest intake first; list items embed doctors and age', async () => {
    await seed();
    const res = await admin.get(pUrl());
    expect(names(res)).toEqual(['Dawood Khan', 'Çağla Demir', 'Bilal Hossain', 'Amina Rahman']);
    expect(res.body.meta.pagination).toMatchObject({ page: 1, perPage: 20, total: 4, totalPages: 1 });
    const bilal = res.body.data.find((p: { name: string }) => p.name === 'Bilal Hossain');
    expect(bilal.age).toBe(30);
    expect(bilal.doctors.map((d: { name: string }) => d.name).sort()).toEqual([
      'Doctor Alpha',
      'Doctor Beta',
    ]);
    expect(bilal).not.toHaveProperty('email');
  });

  it('search: name prefix, accents, email, phone (intl + local), code', async () => {
    await seed();
    expect(names(await admin.get(pUrl('?q=bil')))).toEqual(['Bilal Hossain']);
    expect(names(await admin.get(pUrl('?q=hossain%20bil')))).toEqual(['Bilal Hossain']);
    expect(names(await admin.get(pUrl('?q=cagla')))).toEqual(['Çağla Demir']);
    expect(names(await admin.get(pUrl('?q=amina@x')))).toEqual(['Amina Rahman']);
    expect(names(await admin.get(pUrl('?q=%2B8801711000004')))).toEqual(['Dawood Khan']);
    expect(names(await admin.get(pUrl('?q=01711000003')))).toEqual(['Çağla Demir']);
    expect(names(await admin.get(pUrl('?q=PT-000002')))).toEqual(['Bilal Hossain']);
    expect(names(await admin.get(pUrl('?q=pt3')))).toEqual(['Çağla Demir']);
    expect(names(await admin.get(pUrl('?q=zzz')))).toEqual([]);
  });

  it('filters: condition, severity, careStatus, gender (multi-value, combined)', async () => {
    await seed();
    expect(names(await admin.get(pUrl('?condition=type-2-diabetes&sort=name')))).toEqual([
      'Bilal Hossain',
      'Çağla Demir',
    ]);
    expect(
      names(await admin.get(pUrl('?condition=type-2-diabetes,asthma&severity=HIGH,CRITICAL&sort=name'))),
    ).toEqual(['Bilal Hossain', 'Çağla Demir']);
    expect(names(await admin.get(pUrl('?careStatus=ADMITTED&gender=MALE')))).toEqual(['Bilal Hossain']);
    expect(names(await admin.get(pUrl('?careStatus=DISCHARGED')))).toEqual(['Dawood Khan']);
    expect((await admin.get(pUrl('?severity=BAD'))).status).toBe(422);
  });

  it('filters: doctor, unassigned, intake range, age range', async () => {
    const { d1, d2 } = await seed();
    expect(names(await admin.get(pUrl(`?doctorId=${d1.id}&sort=name`)))).toEqual([
      'Amina Rahman',
      'Bilal Hossain',
    ]);
    expect(names(await admin.get(pUrl(`?doctorId=${d2.id}`)))).toEqual(['Bilal Hossain']);
    expect(names(await admin.get(pUrl('?unassigned=true&sort=name')))).toEqual([
      'Çağla Demir',
      'Dawood Khan',
    ]);
    expect((await admin.get(pUrl(`?doctorId=${d1.id}&unassigned=true`))).status).toBe(422);

    expect(names(await admin.get(pUrl('?intakeFrom=2024-02-01&intakeTo=2024-03-31&sort=name')))).toEqual([
      'Bilal Hossain',
      'Çağla Demir',
    ]);
    expect(names(await admin.get(pUrl('?intakeTo=2024-02-10&sort=name')))).toEqual([
      'Amina Rahman',
      'Bilal Hossain',
    ]);
    expect((await admin.get(pUrl('?intakeFrom=2024-03-01&intakeTo=2024-02-01'))).status).toBe(422);

    expect(names(await admin.get(pUrl('?ageMin=30&ageMax=40&sort=name')))).toEqual([
      'Bilal Hossain',
      'Çağla Demir',
    ]);
    expect(names(await admin.get(pUrl('?ageMin=41')))).toEqual(['Dawood Khan']);
    expect(names(await admin.get(pUrl('?ageMax=29')))).toEqual(['Amina Rahman']);
    expect((await admin.get(pUrl('?ageMin=50&ageMax=40'))).status).toBe(422);
  });

  it('sorting and pagination are deterministic', async () => {
    await seed();
    expect(names(await admin.get(pUrl('?sort=-name')))).toEqual([
      'Dawood Khan',
      'Çağla Demir',
      'Bilal Hossain',
      'Amina Rahman',
    ]);
    expect(names(await admin.get(pUrl('?sort=intakeDate')))[0]).toBe('Amina Rahman');
    const p1 = await admin.get(pUrl('?perPage=3&page=1&sort=name'));
    const p2 = await admin.get(pUrl('?perPage=3&page=2&sort=name'));
    expect(names(p1)).toEqual(['Amina Rahman', 'Bilal Hossain', 'Çağla Demir']);
    expect(names(p2)).toEqual(['Dawood Khan']);
    expect(p1.body.meta.pagination).toMatchObject({
      total: 4,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });
    expect(p2.body.meta.pagination).toMatchObject({ hasNextPage: false, hasPrevPage: true });
    expect(names(await admin.get(pUrl('?page=9&perPage=3')))).toEqual([]);
    expect((await admin.get(pUrl('?perPage=101'))).status).toBe(422);
    expect((await admin.get(pUrl('?sort=password'))).status).toBe(422);
  });

  it("GET /doctors/:id/patients lists only that doctor's patients with the same filters", async () => {
    const { d1, d2 } = await seed();
    expect(names(await admin.get(dUrl(`/${d1.id}/patients?sort=name`)))).toEqual([
      'Amina Rahman',
      'Bilal Hossain',
    ]);
    expect(names(await admin.get(dUrl(`/${d1.id}/patients?severity=HIGH`)))).toEqual(['Bilal Hossain']);
    expect(names(await admin.get(dUrl(`/${d2.id}/patients?q=amina`)))).toEqual([]);
    expect((await admin.get(dUrl('/aaaaaaaaaaaaaaaaaaaaaaaa/patients'))).status).toBe(404);
    expect((await viewer.get(dUrl(`/${d1.id}/patients`))).status).toBe(200);
  });

  it('GET /patients/options: name-sorted, limited, excludes patients of a doctor', async () => {
    const { d1 } = await seed();
    const all = await admin.get(pUrl('/options?limit=3'));
    expect(all.body.data).toHaveLength(3);
    expect(all.body.data[0]).toMatchObject({ name: 'Amina Rahman', condition: { key: 'asthma' } });
    expect(all.body.data[0]).toHaveProperty('age');
    const available = await admin.get(pUrl(`/options?excludeDoctorId=${d1.id}`));
    expect(available.body.data.map((p: { name: string }) => p.name)).toEqual(['Çağla Demir', 'Dawood Khan']);
    expect((await admin.get(pUrl('/options?limit=21'))).status).toBe(422);
  });
});

describe('taxonomy usage', () => {
  it('a condition used by a patient cannot be deleted', async () => {
    await createPatient({ condition: 'asthma' });
    const list = await admin.get('/api/v1/taxonomies?type=CONDITION');
    const asthma = list.body.data.find((t: { key: string }) => t.key === 'asthma');
    const res = await (await loginAs(app, 'SUPER_ADMIN')).client.delete(`/api/v1/taxonomies/${asthma.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TAXONOMY_IN_USE');
  });
});

describe('doctor options for a patient', () => {
  it('excludePatientId hides doctors already linked to that patient', async () => {
    const d1 = await createDoctor({ name: 'Linked Doctor' });
    await createDoctor({ name: 'Free Doctor' });
    const p = await createPatient({ doctorIds: [d1.id] });
    const res = await admin.get(dUrl(`/options?excludePatientId=${p.id}`));
    expect(res.body.data.map((d: { name: string }) => d.name)).toEqual(['Free Doctor']);
  });
});

describe('derived data stays consistent', () => {
  it('doctor patients counter equals active assignments after a mix of operations', async () => {
    const d1 = await createDoctor();
    const d2 = await createDoctor();
    const a = await createPatient({ doctorIds: [d1.id, d2.id] });
    const b = await createPatient();
    await admin.put(dUrl(`/${d1.id}/patients/${b.id}`));
    await admin.delete(dUrl(`/${d2.id}/patients/${a.id}`));
    await admin.delete(pUrl(`/${a.id}?version=0`));
    await expectCounterInvariants();
    expect(await DoctorModel.countDocuments({ activePatientCount: { $gt: 0 } })).toBe(1);
  });
});
