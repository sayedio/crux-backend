/**
 * Runs the named queries Q1–Q14 (DATABASE_DESIGN §5.4) with explain('executionStats') and prints the winning
 * plan, index and cost of each. Exits 1 if any plan contains a COLLSCAN.
 *
 *   npm run db:explain
 *
 * Read-only. For meaningful plans run it against a seeded database (npm run db:seed).
 */
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../src/core/db/connection';
import { SessionModel } from '../src/modules/auth/session.model';
import { AssignmentModel } from '../src/modules/assignments/assignment.model';
import { DOCTOR_SORT_SPECS } from '../src/modules/doctors/doctor.constants';
import { DoctorModel } from '../src/modules/doctors/doctor.model';
import { buildDoctorFilter } from '../src/modules/doctors/doctor.repository';
import { PATIENT_SORT_SPECS } from '../src/modules/patients/patient.constants';
import { PatientModel } from '../src/modules/patients/patient.model';
import { buildPatientFilter } from '../src/modules/patients/patient.repository';
import { UserModel } from '../src/modules/users/user.model';
import { listDoctorsQuerySchema, listPatientsQuerySchema } from '../src/shared';

interface Row {
  query: string;
  stages: string;
  index: string;
  keys: number;
  docs: number;
  returned: number;
  ms: number;
  collscan: boolean;
}

/** Finds the first `executionStats` object anywhere in an explain result. */
function findStats(node: unknown): Record<string, unknown> | undefined {
  if (typeof node !== 'object' || node === null) return undefined;
  const obj = node as Record<string, unknown>;
  if (obj['executionStats'] && typeof obj['executionStats'] === 'object') {
    return obj['executionStats'] as Record<string, unknown>;
  }
  for (const v of Object.values(obj)) {
    const found = findStats(v);
    if (found) return found;
  }
  return undefined;
}

function summarize(name: string, explain: unknown): Row {
  const json = JSON.stringify(explain);
  const stages = [...new Set([...json.matchAll(/"stage":"([A-Z_]+)"/g)].map((m) => m[1] ?? ''))];
  const indexes = [...new Set([...json.matchAll(/"indexName":"([^"]+)"/g)].map((m) => m[1] ?? ''))];
  const stats = findStats(explain) ?? {};
  return {
    query: name,
    stages: stages.join('>'),
    index: indexes.join(', ') || '-',
    keys: Number(stats['totalKeysExamined'] ?? 0),
    docs: Number(stats['totalDocsExamined'] ?? 0),
    returned: Number(stats['nReturned'] ?? 0),
    ms: Number(stats['executionTimeMillis'] ?? 0),
    collscan: stages.includes('COLLSCAN'),
  };
}

const listDoctors = (extra: Record<string, unknown> = {}) => listDoctorsQuerySchema.parse(extra);
const listPatients = (extra: Record<string, unknown> = {}) => listPatientsQuerySchema.parse(extra);

async function main(): Promise<void> {
  await connectDb();
  const rows: Row[] = [];
  const run = async (name: string, explainer: () => Promise<unknown>) =>
    rows.push(summarize(name, await explainer()));

  // Real values from the data so the plans are representative.
  const busiest = await DoctorModel.findOne({}).sort({ activePatientCount: -1 }).lean();
  const doctorId = busiest?._id ?? new mongoose.Types.ObjectId();
  const sampleAssignment = await AssignmentModel.findOne({ status: 'ACTIVE' }).lean();
  const sampleUser = await UserModel.findOne({}).lean();
  const sampleSession = await SessionModel.findOne({}).lean();
  const now = new Date();
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000);

  const q1 = listDoctors();
  await run('Q1  doctor list (default)', () =>
    DoctorModel.find(buildDoctorFilter(q1), { name: 1 })
      .sort(DOCTOR_SORT_SPECS[q1.sort])
      .limit(20)
      .explain('executionStats'),
  );
  await run('Q2  doctors by specialization + date', () =>
    DoctorModel.find({
      isDeleted: false,
      specialization: 'cardiology',
      createdAt: { $gte: yearAgo, $lte: now },
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .explain('executionStats'),
  );
  await run('Q3  doctors by patient load', () =>
    DoctorModel.find({ isDeleted: false })
      .sort({ activePatientCount: -1, _id: 1 })
      .limit(10)
      .explain('executionStats'),
  );
  const q4 = listDoctors({ q: 'rah' });
  await run('Q4  doctor search "rah"', () =>
    DoctorModel.find(buildDoctorFilter(q4), { name: 1 })
      .sort(DOCTOR_SORT_SPECS[q4.sort])
      .limit(20)
      .explain('executionStats'),
  );
  await run("Q5  doctor's patients", () =>
    PatientModel.find({ isDeleted: false, doctorIds: doctorId })
      .sort({ intakeDate: -1, _id: -1 })
      .limit(20)
      .explain('executionStats'),
  );
  await run('Q6  patients by condition + date', () =>
    PatientModel.find({ isDeleted: false, condition: 'asthma', intakeDate: { $gte: yearAgo, $lte: now } })
      .sort({ intakeDate: -1 })
      .limit(20)
      .explain('executionStats'),
  );
  await run('Q7  critical patients', () =>
    PatientModel.find({ isDeleted: false, severity: 'CRITICAL' }, { _id: 1 }).explain('executionStats'),
  );
  await run('Q8  unassigned patients', () =>
    PatientModel.find({ isDeleted: false, activeDoctorCount: 0 })
      .sort({ intakeDate: -1 })
      .limit(20)
      .explain('executionStats'),
  );
  const q9 = listPatients();
  await run('Q9  patient list (default)', () =>
    PatientModel.find(buildPatientFilter(q9))
      .sort(PATIENT_SORT_SPECS[q9.sort])
      .limit(20)
      .explain('executionStats'),
  );
  await run('Q10 intake trend (aggregation)', () =>
    PatientModel.aggregate([
      { $match: { isDeleted: false, intakeDate: { $gte: yearAgo, $lte: now } } },
      { $group: { _id: { $dateTrunc: { date: '$intakeDate', unit: 'month' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]).explain('executionStats'),
  );
  await run('Q11 patients-per-doctor top 10', () =>
    DoctorModel.find({ isDeleted: false })
      .sort({ activePatientCount: -1, _id: 1 })
      .limit(10)
      .explain('executionStats'),
  );
  await run('Q12 assign duplicate check', () =>
    AssignmentModel.find({
      doctorId: sampleAssignment?.doctorId ?? doctorId,
      patientId: sampleAssignment?.patientId ?? new mongoose.Types.ObjectId(),
      status: 'ACTIVE',
    }).explain('executionStats'),
  );
  await run('Q13 login by email', () =>
    UserModel.find({ email: sampleUser?.email ?? 'nobody@example.com' })
      .limit(1)
      .explain('executionStats'),
  );
  await run('Q14 refresh by token hash', () =>
    SessionModel.find({ tokenHash: sampleSession?.tokenHash ?? 'none' })
      .limit(1)
      .explain('executionStats'),
  );

  console.table(rows.map(({ collscan: _c, ...r }) => ({ ...r })));
  const bad = rows.filter((r) => r.collscan);
  if (bad.length > 0) {
    console.error(`COLLSCAN found in: ${bad.map((r) => r.query.trim().split(' ')[0]).join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log('All 14 queries use an index (no COLLSCAN).');
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
