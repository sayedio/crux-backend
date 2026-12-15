import { Types } from 'mongoose';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDomainData } from '../scripts/lib/seed-data';
import { AssignmentModel } from '../src/modules/assignments/assignment.model';
import { reconcileAssignments } from '../src/modules/assignments/assignment.reconcile';
import { DoctorModel } from '../src/modules/doctors/doctor.model';
import { PatientModel } from '../src/modules/patients/patient.model';
import { Client, clearDatabase, loginAs, startTestApp, stopTestApp } from './helpers';
import { seedTaxonomies } from './factories';
import { expectCounterInvariants } from './invariants';

let app: Express;
let admin: Client;
let actorId: Types.ObjectId;

beforeAll(async () => {
  app = await startTestApp();
});
afterAll(stopTestApp);
beforeEach(async () => {
  await clearDatabase();
  await seedTaxonomies();
  const a = await loginAs(app, 'ADMIN');
  admin = a.client;
  actorId = a.user._id;
});

describe('seed data', () => {
  it('is deterministic, internally consistent and served correctly by the API', async () => {
    const result = await seedDomainData({ doctors: 20, patients: 400 }, actorId);
    expect(result).toMatchObject({ doctors: 20, patients: 400 });
    expect(result.assignments).toBeGreaterThan(400);
    expect(result.reconcile).toMatchObject({ patientDrift: 0, doctorDrift: 0, orphanAssignments: 0 });
    await expectCounterInvariants();

    // realistic shape
    const unassigned = await PatientModel.countDocuments({ activeDoctorCount: 0 });
    expect(unassigned).toBeGreaterThan(0);
    expect(unassigned).toBeLessThan(400 * 0.12);
    expect(await PatientModel.countDocuments({ severity: 'CRITICAL' })).toBeGreaterThan(0);
    const maxDoctors = await PatientModel.findOne({}).sort({ activeDoctorCount: -1 }).lean();
    expect(maxDoctors?.activeDoctorCount).toBeLessThanOrEqual(10);

    // codes are continuous and the counter continues after them
    const created = await admin.post('/api/v1/doctors', {
      name: 'After Seed',
      specialization: 'cardiology',
      hospital: 'City Hospital',
      phone: '+8801700000000',
      email: 'after.seed@example.com',
    });
    expect(created.body.data.code).toBe('DR-000021');
    const patient = await admin.post('/api/v1/patients', {
      name: 'After Seed',
      dateOfBirth: '1990-01-01',
      gender: 'MALE',
      phone: '+8801700000001',
      condition: 'asthma',
    });
    expect(patient.body.data.code).toBe('PT-000401');

    const list = await admin.get('/api/v1/patients?perPage=5');
    expect(list.status).toBe(200);
    expect(list.body.meta.pagination.total).toBe(401);
    const analytics = await admin.get('/api/v1/analytics/summary?from=2000-01-01&to=2099-01-01');
    expect(analytics.status).toBe(422); // > 5 years
    expect((await admin.get('/api/v1/analytics/summary')).status).toBe(200);

    // the same seed twice gives the same data
    const first = (await PatientModel.find({}).sort({ code: 1 }).limit(3).lean()).map((p) => [
      p.name,
      p.phone,
      p.condition,
    ]);
    await clearDatabase();
    await seedTaxonomies();
    await seedDomainData({ doctors: 20, patients: 400 }, actorId);
    const second = (await PatientModel.find({}).sort({ code: 1 }).limit(3).lean()).map((p) => [
      p.name,
      p.phone,
      p.condition,
    ]);
    expect(second).toEqual(first);
  });
});

describe('reconcile', () => {
  it('reports drift in a dry run, fixes it with fix=true, and is idempotent', async () => {
    await seedDomainData({ doctors: 10, patients: 100 }, actorId);

    // break things the way a bug or a manual edit would
    const doctor = await DoctorModel.findOne({ activePatientCount: { $gt: 0 } }).lean();
    await DoctorModel.collection.updateOne({ _id: doctor!._id }, { $set: { activePatientCount: 999 } });
    const patient = await PatientModel.findOne({ activeDoctorCount: { $gt: 0 } }).lean();
    await PatientModel.collection.updateOne(
      { _id: patient!._id },
      { $set: { doctorIds: [], activeDoctorCount: 0 } },
    );
    // active link to a deleted patient
    const gone = await PatientModel.findOne({
      activeDoctorCount: { $gt: 0 },
      _id: { $ne: patient!._id },
    }).lean();
    await PatientModel.collection.updateOne({ _id: gone!._id }, { $set: { isDeleted: true } });

    const dry = await reconcileAssignments();
    expect(dry.fixed).toBe(false);
    expect(dry.patientDrift).toBeGreaterThanOrEqual(2); // the broken one + the deleted one that still lists doctors
    expect(dry.doctorDrift).toBeGreaterThanOrEqual(1);
    expect(dry.orphanAssignments).toBeGreaterThanOrEqual(1);
    expect((await DoctorModel.findById(doctor!._id).lean())?.activePatientCount).toBe(999); // untouched

    const fixed = await reconcileAssignments({ fix: true });
    expect(fixed.fixed).toBe(true);
    await expectCounterInvariants();
    expect(await AssignmentModel.countDocuments({ patientId: gone!._id, status: 'ACTIVE' })).toBe(0);

    const again = await reconcileAssignments();
    expect(again).toMatchObject({ patientDrift: 0, doctorDrift: 0, orphanAssignments: 0 });
  });
});
