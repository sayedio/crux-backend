import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, clearDatabase, loginAs, startTestApp, stopTestApp } from '../../../../test/helpers';
import { doctorPayload, patientPayload, seedTaxonomies } from '../../../../test/factories';
import { expectCounterInvariants } from '../../../../test/invariants';
import { AssignmentModel } from '../assignment.model';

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

const dUrl = (p = '') => `/api/v1/doctors${p}`;
const pUrl = (p = '') => `/api/v1/patients${p}`;
const link = (doctorId: string, patientId: string) => dUrl(`/${doctorId}/patients/${patientId}`);

const createDoctor = async (overrides: Record<string, unknown> = {}) => {
  const res = await admin.post(dUrl(), doctorPayload(overrides));
  expect(res.status).toBe(201);
  return res.body.data as { id: string; name: string };
};
const createPatient = async (overrides: Record<string, unknown> = {}) => {
  const res = await admin.post(pUrl(), patientPayload(overrides));
  expect(res.status).toBe(201);
  return res.body.data as { id: string; name: string };
};
const doctorCount = async (id: string) => (await admin.get(dUrl(`/${id}`))).body.data.activePatientCount;
const patientCount = async (id: string) => (await admin.get(pUrl(`/${id}`))).body.data.activeDoctorCount;

describe('PUT /doctors/:doctorId/patients/:patientId', () => {
  it('201 for a new link with an AssignmentDto; counters and patient.doctors update', async () => {
    const d = await createDoctor({ name: 'Doctor Link' });
    const p = await createPatient({ name: 'Patient Link' });
    const res = await admin.put(link(d.id, p.id));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'ACTIVE',
      doctor: { id: d.id, name: 'Doctor Link' },
      patient: { id: p.id, name: 'Patient Link' },
      endedAt: null,
      endReason: null,
    });
    expect(res.body.data.assignedBy).toMatchObject({ name: 'Test ADMIN' });
    expect(await doctorCount(d.id)).toBe(1);
    expect(await patientCount(p.id)).toBe(1);
    expect((await admin.get(pUrl(`/${p.id}`))).body.data.doctors.map((x: { id: string }) => x.id)).toEqual([
      d.id,
    ]);
    await expectCounterInvariants();
  });

  it('is idempotent: second PUT is 200 and changes nothing', async () => {
    const d = await createDoctor();
    const p = await createPatient();
    const first = await admin.put(link(d.id, p.id));
    const again = await admin.put(link(d.id, p.id));
    expect(again.status).toBe(200);
    expect(again.body.data.id).toBe(first.body.data.id);
    expect(await doctorCount(d.id)).toBe(1);
    expect(await AssignmentModel.countDocuments({})).toBe(1);
    await expectCounterInvariants();
  });

  it('404 for an unknown doctor or patient, 422 for malformed ids', async () => {
    const d = await createDoctor();
    const p = await createPatient();
    const ghost = 'aaaaaaaaaaaaaaaaaaaaaaaa';
    expect((await admin.put(link(ghost, p.id))).body.error.code).toBe('DOCTOR_NOT_FOUND');
    expect((await admin.put(link(d.id, ghost))).body.error.code).toBe('PATIENT_NOT_FOUND');
    expect((await admin.put(link('nope', p.id))).status).toBe(422);
    expect(await AssignmentModel.countDocuments({})).toBe(0);
  });

  it('11th doctor → 422 PATIENT_DOCTOR_LIMIT and no side effects', async () => {
    const p = await createPatient();
    const doctors = [];
    for (let i = 0; i < 11; i++) doctors.push(await createDoctor());
    for (const d of doctors.slice(0, 10)) expect((await admin.put(link(d.id, p.id))).status).toBe(201);
    const eleventh = doctors[10]!;
    const res = await admin.put(link(eleventh.id, p.id));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('PATIENT_DOCTOR_LIMIT');
    expect(await patientCount(p.id)).toBe(10);
    expect(await doctorCount(eleventh.id)).toBe(0);
    // an existing link is still idempotent at the cap
    expect((await admin.put(link(doctors[0]!.id, p.id))).status).toBe(200);
    await expectCounterInvariants();
  });

  it('viewer → 403, unauthenticated → 401', async () => {
    const d = await createDoctor();
    const p = await createPatient();
    expect((await viewer.put(link(d.id, p.id))).status).toBe(403);
    const anon = new Client(app);
    await anon.get('/api/v1/auth/csrf');
    expect((await anon.put(link(d.id, p.id))).status).toBe(401);
  });

  it('assigning works for ON_LEAVE doctors; a deleted patient is a 404', async () => {
    const d = await createDoctor({ status: 'ON_LEAVE' });
    const p = await createPatient();
    expect((await admin.put(link(d.id, p.id))).status).toBe(201);
    await admin.delete(link(d.id, p.id));
    await admin.delete(pUrl(`/${p.id}?version=0`));
    expect((await admin.put(link(d.id, p.id))).status).toBe(404);
  });
});

describe('DELETE /doctors/:doctorId/patients/:patientId', () => {
  it('ends the link, keeps the row as history, restores counters, message names the doctor', async () => {
    const d = await createDoctor({ name: 'Doctor Remove' });
    const p = await createPatient();
    await admin.put(link(d.id, p.id));
    const res = await admin.delete(link(d.id, p.id));
    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Removed from Dr. Doctor Remove's list");
    expect(await doctorCount(d.id)).toBe(0);
    expect(await patientCount(p.id)).toBe(0);
    const row = await AssignmentModel.findOne({}).lean();
    expect(row).toMatchObject({ status: 'ENDED', endReason: 'REMOVED_FROM_DOCTOR' });
    expect(row?.endedAt).toBeInstanceOf(Date);
    await expectCounterInvariants();
  });

  it('404 ASSIGNMENT_NOT_FOUND when not linked (and on a repeated delete)', async () => {
    const d = await createDoctor();
    const p = await createPatient();
    expect((await admin.delete(link(d.id, p.id))).body.error.code).toBe('ASSIGNMENT_NOT_FOUND');
    await admin.put(link(d.id, p.id));
    expect((await admin.delete(link(d.id, p.id))).status).toBe(200);
    expect((await admin.delete(link(d.id, p.id))).body.error.code).toBe('ASSIGNMENT_NOT_FOUND');
    expect((await admin.delete(link('aaaaaaaaaaaaaaaaaaaaaaaa', p.id))).body.error.code).toBe(
      'DOCTOR_NOT_FOUND',
    );
    expect((await viewer.delete(link(d.id, p.id))).status).toBe(403);
  });

  it('re-assigning after removal creates a NEW active row and keeps the old one', async () => {
    const d = await createDoctor();
    const p = await createPatient();
    await admin.put(link(d.id, p.id));
    await admin.delete(link(d.id, p.id));
    const again = await admin.put(link(d.id, p.id));
    expect(again.status).toBe(201);
    const rows = await AssignmentModel.find({}).lean();
    expect(rows.map((r) => r.status).sort()).toEqual(['ACTIVE', 'ENDED']);
    await expectCounterInvariants();
  });
});

describe('GET /patients/:patientId/assignments', () => {
  it('returns active links first, then history newest first', async () => {
    const d1 = await createDoctor({ name: 'Doctor One' });
    const d2 = await createDoctor({ name: 'Doctor Two' });
    const d3 = await createDoctor({ name: 'Doctor Three' });
    const p = await createPatient();
    await admin.put(link(d1.id, p.id));
    await admin.put(link(d2.id, p.id));
    await admin.delete(link(d1.id, p.id));
    await admin.put(link(d3.id, p.id));

    const res = await viewer.get(pUrl(`/${p.id}/assignments`));
    expect(res.status).toBe(200);
    const rows = res.body.data as { status: string; doctor: { name: string }; endReason: string | null }[];
    expect(rows.map((r) => [r.doctor.name, r.status])).toEqual([
      ['Doctor Three', 'ACTIVE'],
      ['Doctor Two', 'ACTIVE'],
      ['Doctor One', 'ENDED'],
    ]);
    expect(rows[2]).toMatchObject({ endReason: 'REMOVED_FROM_DOCTOR' });
    expect((rows[2] as unknown as { endedBy: { name: string } }).endedBy.name).toBe('Test ADMIN');
  });

  it('keeps history of a deleted patient out (404) and unknown patient is 404', async () => {
    const p = await createPatient();
    expect((await admin.get(pUrl('/aaaaaaaaaaaaaaaaaaaaaaaa/assignments'))).status).toBe(404);
    await admin.delete(pUrl(`/${p.id}?version=0`));
    expect((await admin.get(pUrl(`/${p.id}/assignments`))).status).toBe(404);
  });
});

describe('concurrency (transactions keep counters exact)', () => {
  it('parallel PUTs of the same pair create exactly one active link', async () => {
    const d = await createDoctor();
    const p = await createPatient();
    const results = await Promise.all(Array.from({ length: 6 }, () => admin.put(link(d.id, p.id))));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.every((s) => [200, 201, 409].includes(s))).toBe(true);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(await AssignmentModel.countDocuments({ status: 'ACTIVE' })).toBe(1);
    await expectCounterInvariants();
  });

  it('12 doctors racing for one patient: exactly 10 links, the rest get PATIENT_DOCTOR_LIMIT', async () => {
    const p = await createPatient();
    const doctors = [];
    for (let i = 0; i < 12; i++) doctors.push(await createDoctor());
    const results = await Promise.all(doctors.map((d) => admin.put(link(d.id, p.id))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    const rejected = results.filter((r) => r.status !== 201);
    expect(rejected).toHaveLength(2);
    expect(rejected.every((r) => r.status === 422 && r.body.error.code === 'PATIENT_DOCTOR_LIMIT')).toBe(
      true,
    );
    expect(await patientCount(p.id)).toBe(10);
    await expectCounterInvariants();
  });

  it('many patients assigned to one doctor in parallel: the doctor counter is exact', async () => {
    const d = await createDoctor();
    const patients = [];
    for (let i = 0; i < 12; i++) patients.push(await createPatient());
    const results = await Promise.all(patients.map((p) => admin.put(link(d.id, p.id))));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await doctorCount(d.id)).toBe(12);
    await Promise.all(patients.slice(0, 5).map((p) => admin.delete(link(d.id, p.id))));
    expect(await doctorCount(d.id)).toBe(7);
    await expectCounterInvariants();
  });

  it('assigning while the patient is being deleted never leaves an active link behind', async () => {
    const d1 = await createDoctor();
    const d2 = await createDoctor();
    const p = await createPatient({ doctorIds: [d1.id] });
    await Promise.all([admin.delete(pUrl(`/${p.id}?version=0`)), admin.put(link(d2.id, p.id))]);
    await expectCounterInvariants();
  });
});
