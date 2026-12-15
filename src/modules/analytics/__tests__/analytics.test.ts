import { Types } from 'mongoose';
import type { Express } from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client, clearDatabase, loginAs, startTestApp, stopTestApp } from '../../../../test/helpers';
import { doctorPayload, patientPayload, seedTaxonomies } from '../../../../test/factories';
import { DoctorModel } from '../../doctors/doctor.model';
import { analyticsRepository } from '../analytics.repository';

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
afterEach(() => vi.restoreAllMocks());

const aUrl = (p: string) => `/api/v1/analytics${p}`;
// Test helper: response bodies are untyped JSON.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const data = <T = Record<string, any>>(res: { body: { data: T } }): T => res.body.data;

const createDoctor = async (overrides: Record<string, unknown> = {}) =>
  (await admin.post('/api/v1/doctors', doctorPayload(overrides))).body.data as { id: string };
const createPatient = async (overrides: Record<string, unknown> = {}) => {
  const res = await admin.post('/api/v1/patients', patientPayload(overrides));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { id: string };
};
const setDoctorCreatedAt = (id: string, iso: string) =>
  DoctorModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { createdAt: new Date(iso) } });
const dobYearsAgo = (years: number): string => {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear() - years, n.getUTCMonth(), n.getUTCDate()))
    .toISOString()
    .slice(0, 10);
};

describe('GET /analytics/summary', () => {
  it('counts totals, status splits, and new-vs-previous-window deltas', async () => {
    const d1 = await createDoctor({ status: 'ACTIVE' });
    const d2 = await createDoctor({ status: 'ON_LEAVE' });
    const d3 = await createDoctor({ status: 'INACTIVE' });
    await setDoctorCreatedAt(d1.id, '2024-03-10T10:00:00Z'); // in range
    await setDoctorCreatedAt(d2.id, '2024-02-15T10:00:00Z'); // previous window
    await setDoctorCreatedAt(d3.id, '2023-06-01T10:00:00Z'); // neither

    await createPatient({
      intakeDate: '2024-03-05',
      severity: 'CRITICAL',
      careStatus: 'ADMITTED',
      doctorIds: [d1.id],
    });
    await createPatient({ intakeDate: '2024-03-20', doctorIds: [d1.id, d2.id] });
    await createPatient({ intakeDate: '2024-03-31' }); // last day, inclusive; unassigned
    await createPatient({ intakeDate: '2024-02-10', careStatus: 'ADMITTED' }); // previous window
    await createPatient({ intakeDate: '2024-01-31' }); // previous window (starts 2024-01-30)
    await createPatient({ intakeDate: '2023-12-01' }); // neither

    const res = await viewer.get(aUrl('/summary?from=2024-03-01&to=2024-03-31'));
    expect(res.status).toBe(200);
    expect(data(res)).toEqual({
      range: { from: '2024-03-01T00:00:00.000Z', to: '2024-03-31T23:59:59.999Z' },
      doctors: { total: 3, active: 1, onLeave: 1, newInRange: 1, newPrevRange: 1 },
      patients: { total: 6, critical: 1, unassigned: 4, admitted: 2, newInRange: 3, newPrevRange: 2 },
      assignments: { active: 3, avgPatientsPerDoctor: 3 },
    });
  });

  it('defaults to the last 30 UTC days (today included)', async () => {
    const res = await admin.get(aUrl('/summary'));
    const { from, to } = data<{ range: { from: string; to: string } }>(res).range;
    const today = new Date().toISOString().slice(0, 10);
    expect(to).toBe(`${today}T23:59:59.999Z`);
    const days = (new Date(to).getTime() - new Date(from).getTime() + 1) / 86_400_000;
    expect(days).toBe(30);
    expect(from.endsWith('T00:00:00.000Z')).toBe(true);
  });

  it('works on an empty database (zeros, no division by zero)', async () => {
    expect(data(await admin.get(aUrl('/summary'))).assignments).toEqual({
      active: 0,
      avgPatientsPerDoctor: 0,
    });
  });

  it('rounds the average to one decimal', async () => {
    const d1 = await createDoctor();
    const d2 = await createDoctor();
    const d3 = await createDoctor();
    const p1 = await createPatient({ doctorIds: [d1.id, d2.id, d3.id] });
    await createPatient({ doctorIds: [d1.id] });
    expect(p1.id).toBeTruthy();
    expect(data(await admin.get(aUrl('/summary'))).assignments.avgPatientsPerDoctor).toBe(1.3); // 4 / 3
  });

  it('INVALID_DATE_RANGE: reversed and wider than 5 years; malformed → VALIDATION_FAILED', async () => {
    const reversed = await admin.get(aUrl('/summary?from=2024-03-10&to=2024-03-01'));
    expect(reversed.status).toBe(422);
    expect(reversed.body.error.code).toBe('INVALID_DATE_RANGE');
    const wide = await admin.get(aUrl('/summary?from=2015-01-01&to=2024-03-01'));
    expect(wide.body.error.code).toBe('INVALID_DATE_RANGE');
    const bad = await admin.get(aUrl('/summary?from=yesterday'));
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('GET /analytics/trends', () => {
  it('daily patient intake is gap-filled with zeros and totals match', async () => {
    await createPatient({ intakeDate: '2024-03-01' });
    await createPatient({ intakeDate: '2024-03-01' });
    await createPatient({ intakeDate: '2024-03-04' });
    const res = await viewer.get(aUrl('/trends?metric=patients&interval=day&from=2024-03-01&to=2024-03-05'));
    expect(res.status).toBe(200);
    expect(data(res)).toEqual({
      metric: 'patients',
      interval: 'day',
      timezone: 'UTC',
      points: [
        { bucket: '2024-03-01', count: 2 },
        { bucket: '2024-03-02', count: 0 },
        { bucket: '2024-03-03', count: 0 },
        { bucket: '2024-03-04', count: 1 },
        { bucket: '2024-03-05', count: 0 },
      ],
      total: 3,
    });
  });

  it('weekly buckets start on Monday and include the (partial) first week', async () => {
    await createPatient({ intakeDate: '2024-03-06' }); // Wed → week of Mon 2024-03-04
    await createPatient({ intakeDate: '2024-03-11' }); // Mon
    const res = await admin.get(aUrl('/trends?metric=patients&interval=week&from=2024-03-06&to=2024-03-24'));
    expect(data(res).points).toEqual([
      { bucket: '2024-03-04', count: 1 },
      { bucket: '2024-03-11', count: 1 },
      { bucket: '2024-03-18', count: 0 },
    ]);
  });

  it('monthly buckets', async () => {
    await createPatient({ intakeDate: '2024-01-15' });
    await createPatient({ intakeDate: '2024-03-31' });
    const res = await admin.get(aUrl('/trends?metric=patients&interval=month&from=2024-01-01&to=2024-04-10'));
    expect(data(res).points).toEqual([
      { bucket: '2024-01-01', count: 1 },
      { bucket: '2024-02-01', count: 0 },
      { bucket: '2024-03-01', count: 1 },
      { bucket: '2024-04-01', count: 0 },
    ]);
  });

  it('doctor onboarding is bucketed in the requested time zone', async () => {
    const d = await createDoctor();
    await setDoctorCreatedAt(d.id, '2024-03-10T22:00:00Z'); // 04:00 on Mar 11 in Dhaka (UTC+6)
    const q = 'metric=doctors&interval=day&from=2024-03-09&to=2024-03-12';
    const utc = data(await admin.get(aUrl(`/trends?${q}&tz=UTC`)));
    expect(utc.points.find((p: { count: number }) => p.count === 1).bucket).toBe('2024-03-10');
    const dhaka = data(await admin.get(aUrl(`/trends?${q}&tz=Asia/Dhaka`)));
    expect(dhaka.timezone).toBe('Asia/Dhaka');
    expect(dhaka.points).toEqual([
      { bucket: '2024-03-09', count: 0 },
      { bucket: '2024-03-10', count: 0 },
      { bucket: '2024-03-11', count: 1 },
      { bucket: '2024-03-12', count: 0 },
    ]);
  });

  it('DST: daily buckets across a spring-forward day stay one per calendar day', async () => {
    const res = await admin.get(
      aUrl('/trends?metric=doctors&interval=day&from=2024-03-09&to=2024-03-11&tz=America/New_York'),
    );
    expect(data(res).points.map((p: { bucket: string }) => p.bucket)).toEqual([
      '2024-03-09',
      '2024-03-10',
      '2024-03-11',
    ]);
  });

  it('patient intake is a calendar date: tz does not shift it (response reports UTC)', async () => {
    await createPatient({ intakeDate: '2024-03-10' });
    const res = await admin.get(
      aUrl('/trends?metric=patients&interval=day&from=2024-03-09&to=2024-03-11&tz=America/New_York'),
    );
    expect(data(res).timezone).toBe('UTC');
    expect(data(res).points).toEqual([
      { bucket: '2024-03-09', count: 0 },
      { bucket: '2024-03-10', count: 1 },
      { bucket: '2024-03-11', count: 0 },
    ]);
  });

  it('defaults to the last 30 days; validation and limits', async () => {
    const res = await admin.get(aUrl('/trends?metric=patients'));
    expect(data(res).interval).toBe('day');
    expect(data(res).points).toHaveLength(30);

    expect((await admin.get(aUrl('/trends'))).status).toBe(422);
    expect((await admin.get(aUrl('/trends?metric=nope'))).status).toBe(422);
    expect((await admin.get(aUrl('/trends?metric=doctors&tz=Mars/Base'))).status).toBe(422);
    const tooMany = await admin.get(
      aUrl('/trends?metric=patients&interval=day&from=2022-01-01&to=2024-01-01'),
    );
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.code).toBe('INVALID_DATE_RANGE');
    const reversed = await admin.get(aUrl('/trends?metric=patients&from=2024-03-10&to=2024-03-01'));
    expect(reversed.body.error.code).toBe('INVALID_DATE_RANGE');
  });
});

describe('GET /analytics/patients-per-doctor', () => {
  async function seed() {
    const cardio1 = await createDoctor({ name: 'Cardio One', specialization: 'cardiology' });
    const cardio2 = await createDoctor({ name: 'Cardio Two', specialization: 'cardiology' });
    const neuro = await createDoctor({ name: 'Neuro One', specialization: 'neurology' });
    await createDoctor({ name: 'Idle Doctor', specialization: 'oncology' });
    for (let i = 0; i < 7; i++) await createPatient({ doctorIds: [cardio1.id] });
    for (let i = 0; i < 3; i++) await createPatient({ doctorIds: [cardio2.id, neuro.id] });
    return { cardio1, cardio2, neuro };
  }

  it('ranks doctors by load and returns a zero-filled workload histogram', async () => {
    await seed();
    const res = await viewer.get(aUrl('/patients-per-doctor?limit=3'));
    expect(res.status).toBe(200);
    expect(
      data(res).top.map((t: { doctor: { name: string }; activePatientCount: number }) => [
        t.doctor.name,
        t.activePatientCount,
      ]),
    ).toEqual([
      ['Cardio One', 7],
      ['Cardio Two', 3],
      ['Neuro One', 3],
    ]);
    expect(data(res).top[0].doctor.specialization).toEqual({ key: 'cardiology', label: 'Cardiology' });
    expect(data(res).distribution).toEqual([
      { bucket: '0', count: 1 },
      { bucket: '1–5', count: 2 },
      { bucket: '6–10', count: 1 },
      { bucket: '11–20', count: 0 },
      { bucket: '21–50', count: 0 },
      { bucket: '51+', count: 0 },
    ]);
  });

  it('filters by specialization (multi) for both the ranking and the histogram', async () => {
    await seed();
    const res = await admin.get(aUrl('/patients-per-doctor?specialization=neurology,oncology'));
    expect(data(res).top.map((t: { doctor: { name: string } }) => t.doctor.name)).toEqual([
      'Neuro One',
      'Idle Doctor',
    ]);
    expect(data(res).distribution.find((b: { bucket: string }) => b.bucket === '0').count).toBe(1);
  });

  it('validates limit (3–25)', async () => {
    expect((await admin.get(aUrl('/patients-per-doctor?limit=2'))).status).toBe(422);
    expect((await admin.get(aUrl('/patients-per-doctor?limit=26'))).status).toBe(422);
    expect((await admin.get(aUrl('/patients-per-doctor?limit=25'))).status).toBe(200);
  });
});

describe('GET /analytics/distribution', () => {
  it('severity follows the severity ladder with shares that sum to 1', async () => {
    await createPatient({ severity: 'CRITICAL' });
    await createPatient({ severity: 'LOW' });
    await createPatient({ severity: 'LOW' });
    await createPatient({ severity: 'LOW' });
    const res = await viewer.get(aUrl('/distribution?dimension=severity'));
    expect(data(res)).toEqual({
      dimension: 'severity',
      total: 4,
      items: [
        { key: 'LOW', label: 'Low', count: 3, share: 0.75 },
        { key: 'CRITICAL', label: 'Critical', count: 1, share: 0.25 },
      ],
    });
  });

  it('careStatus and gender', async () => {
    await createPatient({ careStatus: 'ADMITTED', gender: 'MALE' });
    await createPatient({ careStatus: 'OUTPATIENT', gender: 'FEMALE' });
    await createPatient({ careStatus: 'OUTPATIENT', gender: 'FEMALE' });
    const care = data(await admin.get(aUrl('/distribution?dimension=careStatus')));
    expect(care.items.map((i: { key: string }) => i.key)).toEqual(['ADMITTED', 'OUTPATIENT']);
    const gender = data(await admin.get(aUrl('/distribution?dimension=gender')));
    expect(gender.items.map((i: { key: string; count: number }) => [i.key, i.count])).toEqual([
      ['FEMALE', 2],
      ['MALE', 1],
    ]);
  });

  it('condition: top 8 by count then a single "Other" with taxonomy labels', async () => {
    const conditions = [
      'hypertension',
      'type-2-diabetes',
      'asthma',
      'migraine',
      'depression',
      'anxiety',
      'arthritis',
      'pneumonia',
      'fracture',
      'cancer',
    ];
    // hypertension x3, type-2-diabetes x2, rest x1
    for (const [i, c] of conditions.entries()) {
      for (let n = 0; n < (i === 0 ? 3 : i === 1 ? 2 : 1); n++) await createPatient({ condition: c });
    }
    await createPatient({ condition: 'other' });
    const res = data(await admin.get(aUrl('/distribution?dimension=condition')));
    expect(res.total).toBe(14);
    expect(res.items).toHaveLength(9);
    expect(res.items[0]).toMatchObject({ key: 'hypertension', label: 'Hypertension', count: 3 });
    expect(res.items[1]).toMatchObject({ key: 'type-2-diabetes', label: 'Type 2 Diabetes', count: 2 });
    const other = res.items[8];
    expect(other).toMatchObject({ key: 'other', label: 'Other', count: 3 }); // 2 beyond the top 8 + the real "other"
    expect(res.items.reduce((s: number, i: { share: number }) => s + i.share, 0)).toBeCloseTo(1, 2);
  });

  it('specialization counts doctors', async () => {
    await createDoctor({ specialization: 'cardiology' });
    await createDoctor({ specialization: 'cardiology' });
    await createDoctor({ specialization: 'neurology' });
    const res = data(await admin.get(aUrl('/distribution?dimension=specialization')));
    expect(res).toMatchObject({ total: 3 });
    expect(res.items[0]).toMatchObject({ key: 'cardiology', label: 'Cardiology', count: 2 });
  });

  it('ageGroup uses exact ages and orders youngest → oldest', async () => {
    for (const age of [5, 12, 13, 17, 18, 29, 30, 44, 45, 59, 60, 74, 75, 90]) {
      await createPatient({ dateOfBirth: dobYearsAgo(age) });
    }
    const res = data(await admin.get(aUrl('/distribution?dimension=ageGroup')));
    expect(res.total).toBe(14);
    expect(res.items.map((i: { key: string; count: number }) => [i.key, i.count])).toEqual([
      ['0–12', 2],
      ['13–17', 2],
      ['18–29', 2],
      ['30–44', 2],
      ['45–59', 2],
      ['60–74', 2],
      ['75+', 2],
    ]);
  });

  it('empty data → total 0, no items; unknown dimension → 422', async () => {
    expect(data(await admin.get(aUrl('/distribution?dimension=ageGroup')))).toEqual({
      dimension: 'ageGroup',
      total: 0,
      items: [],
    });
    expect((await admin.get(aUrl('/distribution?dimension=height'))).status).toBe(422);
    expect((await admin.get(aUrl('/distribution'))).status).toBe(422);
  });
});

describe('caching', () => {
  it('serves a repeated request from cache and invalidates after a write', async () => {
    await createPatient();
    const spy = vi.spyOn(analyticsRepository.patients, 'count');

    const first = await admin.get(aUrl('/summary'));
    const callsAfterFirst = spy.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    const second = await admin.get(aUrl('/summary'));
    expect(second.body).toEqual(first.body);
    expect(spy.mock.calls.length).toBe(callsAfterFirst); // no new DB reads

    await createPatient();
    const third = await admin.get(aUrl('/summary'));
    expect(third.body.data.patients.total).toBe(2);
    expect(spy.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it('a doctor-side change also invalidates (assignment counters)', async () => {
    const d = await createDoctor();
    const p = await createPatient();
    expect(data(await admin.get(aUrl('/summary'))).assignments.active).toBe(0);
    await admin.put(`/api/v1/doctors/${d.id}/patients/${p.id}`);
    expect(data(await admin.get(aUrl('/summary'))).assignments.active).toBe(1);
    await admin.delete(`/api/v1/doctors/${d.id}/patients/${p.id}`);
    expect(data(await admin.get(aUrl('/summary'))).assignments.active).toBe(0);
  });
});

describe('access control', () => {
  it('all four endpoints: viewer allowed, anonymous 401', async () => {
    const anon = new Client(app);
    for (const path of [
      '/summary',
      '/trends?metric=patients',
      '/patients-per-doctor',
      '/distribution?dimension=severity',
    ]) {
      expect((await viewer.get(aUrl(path))).status, path).toBe(200);
      expect((await anon.get(aUrl(path))).status, path).toBe(401);
    }
  });
});
