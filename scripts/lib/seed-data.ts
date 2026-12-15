import { faker } from '@faker-js/faker';
import { Types } from 'mongoose';
import { CounterModel, formatCode } from '../../src/core/db/counter.model';
import { AssignmentModel, type AssignmentRecord } from '../../src/modules/assignments/assignment.model';
import {
  reconcileAssignments,
  type ReconcileReport,
} from '../../src/modules/assignments/assignment.reconcile';
import { deriveDoctorFields } from '../../src/modules/doctors/doctor.derived';
import { DoctorModel } from '../../src/modules/doctors/doctor.model';
import { dateOnlyToDate, derivePatientFields } from '../../src/modules/patients/patient.derived';
import { PatientModel } from '../../src/modules/patients/patient.model';
import { TAXONOMY_SEED } from '../../src/modules/taxonomies/taxonomy.seed';
import {
  BLOOD_GROUPS,
  type CareStatus,
  type DoctorStatus,
  type Gender,
  type Severity,
} from '../../src/shared';

export interface SeedSizes {
  doctors: number;
  patients: number;
}
export const DEFAULT_SIZES: SeedSizes = { doctors: 50, patients: 5000 };

const HOSPITALS = [
  'Dhaka Medical College Hospital',
  'Square Hospital',
  'United Hospital',
  'Evercare Hospital',
  'Labaid Specialized Hospital',
  'Popular Medical Centre',
  'Ibn Sina Hospital',
  'BSMMU',
  'Apollo Clinic',
  'City Care Hospital',
  'Green Life Hospital',
  'National Heart Foundation',
];
const CITIES = ['Dhaka', 'Chattogram', 'Sylhet', 'Rajshahi', 'Khulna', 'Barishal', 'Rangpur', 'Cumilla'];
const NOTES = [
  'Follow-up in two weeks.',
  'Allergic to penicillin.',
  'Family history of hypertension.',
  'Prefers morning appointments.',
  'Monitor blood pressure daily.',
  'Referred from a primary care clinic.',
];

const DAY = 86_400_000;
const MONTHS_BACK = 18;

const weighted = <T>(items: readonly [T, number][]): T => {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = faker.number.float({ min: 0, max: total });
  for (const [item, w] of items) {
    r -= w;
    if (r <= 0) return item;
  }
  return items[items.length - 1]![0];
};

/** A moment in the last 18 months with mild yearly seasonality (more intake in autumn/winter). */
function seasonalDate(now: number): Date {
  for (;;) {
    const offset = faker.number.int({ min: 0, max: Math.round(MONTHS_BACK * 30.4) });
    const date = new Date(now - offset * DAY);
    const dayOfYear = Math.floor((+date - Date.UTC(date.getUTCFullYear(), 0, 0)) / DAY);
    const weight = 0.75 + 0.25 * Math.sin((2 * Math.PI * (dayOfYear - 100)) / 365); // 0.5 .. 1
    if (faker.number.float({ min: 0, max: 1 }) <= weight) return date;
  }
}
const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');

async function insertInBatches<T>(
  items: T[],
  insert: (batch: T[]) => Promise<unknown>,
  size = 1000,
): Promise<void> {
  for (let i = 0; i < items.length; i += size) await insert(items.slice(i, i + size));
}

export interface SeedResult {
  doctors: number;
  patients: number;
  assignments: number;
  reconcile: ReconcileReport;
}

/**
 * Deterministic demo data (faker seed 42): realistic skew (10% of doctors carry ~35% of patient links, ~4%
 * of patients unassigned, ~6% critical), intake dates over 18 months, ~8k assignments, some ended history.
 * Derived fields come from the same helpers the services use; counters are set directly and then verified
 * by reconcile (which must report no drift).
 */
export async function seedDomainData(sizes: SeedSizes, actorId: Types.ObjectId): Promise<SeedResult> {
  faker.seed(42);
  const now = Date.now();
  const specializations = TAXONOMY_SEED.SPECIALIZATION.map(([k]) => k);
  const conditions = TAXONOMY_SEED.CONDITION.map(([k]) => k);
  const conditionWeights = conditions.map((k, i) => [k, Math.max(1, 14 - i)] as [string, number]);

  // ---- doctors ----
  const doctorDocs = Array.from({ length: sizes.doctors }, (_, i) => {
    const name = `${faker.person.firstName()} ${faker.person.lastName()}`;
    const code = formatCode('DR', i + 1);
    const email = `${slug(name)}.${i + 1}@doctor-tracker.example`;
    const phone = `+8801${faker.helpers.arrayElement(['3', '5', '6', '7', '8', '9'])}${faker.string.numeric(8)}`;
    const hospital = faker.helpers.arrayElement(HOSPITALS);
    const createdAt = seasonalDate(now);
    return {
      _id: new Types.ObjectId(),
      code,
      name,
      specialization: faker.helpers.arrayElement(specializations),
      hospital,
      phone,
      email,
      status: weighted<DoctorStatus>([
        ['ACTIVE', 88],
        ['ON_LEAVE', 8],
        ['INACTIVE', 4],
      ]),
      activePatientCount: 0,
      ...deriveDoctorFields({ code, name, hospital, email, phone }),
      createdBy: actorId,
      updatedBy: actorId,
      createdAt,
      updatedAt: createdAt,
    };
  });
  // 10% of doctors are "busy": weight ~4.85x the others => ~35% of all links.
  const busy = new Set(
    faker.helpers.arrayElements(
      doctorDocs.map((_, i) => i),
      Math.max(1, Math.round(sizes.doctors * 0.1)),
    ),
  );
  const doctorWeights = doctorDocs.map((_, i): [number, number] => [i, busy.has(i) ? 4.85 : 1]);

  // ---- patients + assignments ----
  const patientDocs = [];
  const assignmentDocs: Omit<AssignmentRecord, '_id'>[] = [];
  const doctorLoad = new Array<number>(sizes.doctors).fill(0);

  for (let i = 0; i < sizes.patients; i++) {
    const gender = weighted<Gender>([
      ['FEMALE', 49],
      ['MALE', 49],
      ['OTHER', 2],
    ]);
    const firstName = faker.person.firstName(
      gender === 'OTHER' ? undefined : (gender.toLowerCase() as 'male' | 'female'),
    );
    const name = `${firstName} ${faker.person.lastName()}`;
    const code = formatCode('PT', i + 1);
    const phone = `+8801${faker.helpers.arrayElement(['3', '5', '6', '7', '8', '9'])}${faker.string.numeric(8)}`;
    const email = faker.datatype.boolean(0.5) ? `${slug(name)}.${i + 1}@patient.example` : null;
    const intake = startOfUtcDay(seasonalDate(now));
    const careStatus = weighted<CareStatus>([
      ['OUTPATIENT', 60],
      ['DISCHARGED', 25],
      ['ADMITTED', 15],
    ]);
    const dischargedAt =
      careStatus === 'DISCHARGED'
        ? new Date(
            Math.min(+startOfUtcDay(new Date(now)), +intake + faker.number.int({ min: 1, max: 30 }) * DAY),
          )
        : null;
    const age = Math.min(
      95,
      Math.round(Math.abs(faker.number.float({ min: -1, max: 1 }) ** 2) * 95) +
        faker.number.int({ min: 0, max: 20 }),
    );
    const dob = startOfUtcDay(
      new Date(now - age * 365.25 * DAY - faker.number.int({ min: 0, max: 364 }) * DAY),
    );
    const createdAt = new Date(Math.min(now, +intake + faker.number.int({ min: 0, max: 20 }) * 3_600_000));

    // doctors: ~4% none, else 1 (50%) / 2 (35%) / 3 (12%) / 4 (3%) weighted by doctor load profile
    const wantsDoctors =
      faker.number.float({ min: 0, max: 1 }) < 0.04
        ? 0
        : weighted([
            [1, 50],
            [2, 35],
            [3, 12],
            [4, 3],
          ]);
    const chosen = new Set<number>();
    while (chosen.size < Math.min(wantsDoctors, sizes.doctors)) chosen.add(weighted(doctorWeights));
    const doctorIdx = [...chosen];

    const patientId = new Types.ObjectId();
    for (const di of doctorIdx) {
      const doctor = doctorDocs[di]!;
      doctorLoad[di] = (doctorLoad[di] ?? 0) + 1;
      const assignedAt = new Date(
        Math.min(now, +createdAt + faker.number.int({ min: 0, max: 48 }) * 3_600_000),
      );
      assignmentDocs.push({
        doctorId: doctor._id,
        patientId,
        status: 'ACTIVE',
        assignedAt,
        assignedBy: actorId,
        endedAt: null,
        endedBy: null,
        endReason: null,
        createdAt: assignedAt,
        updatedAt: assignedAt,
      });
    }
    // ~4% extra history: a past doctor the patient no longer sees
    if (faker.number.float({ min: 0, max: 1 }) < 0.04 && doctorDocs.length > doctorIdx.length) {
      let past = weighted(doctorWeights);
      while (chosen.has(past)) past = weighted(doctorWeights);
      const assignedAt = new Date(+createdAt + 3_600_000);
      const endedAt = new Date(Math.min(now, +assignedAt + faker.number.int({ min: 1, max: 60 }) * DAY));
      assignmentDocs.push({
        doctorId: doctorDocs[past]!._id,
        patientId,
        status: 'ENDED',
        assignedAt,
        assignedBy: actorId,
        endedAt,
        endedBy: actorId,
        endReason: 'REMOVED_FROM_DOCTOR',
        createdAt: assignedAt,
        updatedAt: endedAt,
      });
    }

    patientDocs.push({
      _id: patientId,
      code,
      name,
      dateOfBirth: dob,
      gender,
      phone,
      email,
      bloodGroup: faker.datatype.boolean(0.7) ? faker.helpers.arrayElement(BLOOD_GROUPS) : null,
      address: faker.datatype.boolean(0.6)
        ? {
            line1: faker.location.streetAddress(),
            city: faker.helpers.arrayElement(CITIES),
            country: 'Bangladesh',
          }
        : null,
      condition: weighted(conditionWeights),
      severity: weighted<Severity>([
        ['LOW', 45],
        ['MODERATE', 30],
        ['HIGH', 19],
        ['CRITICAL', 6],
      ]),
      careStatus,
      intakeDate: dateOnlyToDate(dateOnly(intake)),
      dischargedAt,
      notes: faker.datatype.boolean(0.25) ? faker.helpers.arrayElement(NOTES) : null,
      doctorIds: doctorIdx.map((di) => doctorDocs[di]!._id),
      activeDoctorCount: doctorIdx.length,
      ...derivePatientFields({ code, name, email, phone }),
      createdBy: actorId,
      updatedBy: actorId,
      createdAt,
      updatedAt: createdAt,
    });
  }
  doctorDocs.forEach((d, i) => {
    d.activePatientCount = doctorLoad[i] ?? 0;
  });

  await insertInBatches(doctorDocs, (b) => DoctorModel.insertMany(b, { timestamps: false, ordered: false }));
  await insertInBatches(patientDocs, (b) =>
    PatientModel.insertMany(b, { timestamps: false, ordered: false }),
  );
  await insertInBatches(assignmentDocs, (b) =>
    AssignmentModel.insertMany(b, { timestamps: false, ordered: false }),
  );
  await CounterModel.bulkWrite([
    { updateOne: { filter: { _id: 'doctor' }, update: { $max: { seq: sizes.doctors } }, upsert: true } },
    { updateOne: { filter: { _id: 'patient' }, update: { $max: { seq: sizes.patients } }, upsert: true } },
  ]);

  return {
    doctors: doctorDocs.length,
    patients: patientDocs.length,
    assignments: assignmentDocs.length,
    reconcile: await reconcileAssignments({ fix: false }),
  };
}
