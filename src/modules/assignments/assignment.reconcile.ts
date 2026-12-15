import { Types, type AnyBulkWriteOperation } from 'mongoose';
import { AssignmentModel } from './assignment.model';
import { DoctorModel, type DoctorRecord } from '../doctors/doctor.model';
import { PatientModel, type PatientRecord } from '../patients/patient.model';

export interface ReconcileReport {
  fixed: boolean;
  patientsChecked: number;
  doctorsChecked: number;
  /** ACTIVE assignments pointing at a deleted/missing patient or doctor (they should be ended). */
  orphanAssignments: number;
  patientDrift: number;
  doctorDrift: number;
  samples: string[];
}

/**
 * Safety net for the denormalized fields (DATABASE_DESIGN §7). Recomputes, from ACTIVE assignments:
 *   patients.doctorIds / activeDoctorCount and doctors.activePatientCount
 * and reports every mismatch. Dry-run by default; `fix` writes the corrections (idempotent).
 * Orphaned ACTIVE rows (deleted patient/doctor) are ended with reason PATIENT_DELETED when fixing.
 */
export async function reconcileAssignments({
  fix = false,
}: { fix?: boolean } = {}): Promise<ReconcileReport> {
  const [patients, doctors, active] = await Promise.all([
    PatientModel.find({}, { code: 1, doctorIds: 1, activeDoctorCount: 1, isDeleted: 1 })
      .setOptions({ withDeleted: true })
      .lean<Pick<PatientRecord, '_id' | 'code' | 'doctorIds' | 'activeDoctorCount' | 'isDeleted'>[]>()
      .exec(),
    DoctorModel.find({}, { code: 1, activePatientCount: 1, isDeleted: 1 })
      .setOptions({ withDeleted: true })
      .lean<Pick<DoctorRecord, '_id' | 'code' | 'activePatientCount' | 'isDeleted'>[]>()
      .exec(),
    AssignmentModel.find({ status: 'ACTIVE' }, { doctorId: 1, patientId: 1 }).lean().exec(),
  ]);

  const livePatients = new Set(patients.filter((p) => !p.isDeleted).map((p) => String(p._id)));
  const liveDoctors = new Set(doctors.filter((d) => !d.isDeleted).map((d) => String(d._id)));

  const orphans = active.filter(
    (a) => !livePatients.has(String(a.patientId)) || !liveDoctors.has(String(a.doctorId)),
  );
  const valid = active.filter(
    (a) => livePatients.has(String(a.patientId)) && liveDoctors.has(String(a.doctorId)),
  );

  const doctorsOfPatient = new Map<string, string[]>();
  const patientsOfDoctor = new Map<string, number>();
  for (const a of valid) {
    const p = String(a.patientId);
    const d = String(a.doctorId);
    doctorsOfPatient.set(p, [...(doctorsOfPatient.get(p) ?? []), d]);
    patientsOfDoctor.set(d, (patientsOfDoctor.get(d) ?? 0) + 1);
  }

  const samples: string[] = [];
  const note = (msg: string) => {
    if (samples.length < 20) samples.push(msg);
  };
  const patientOps: AnyBulkWriteOperation<PatientRecord>[] = [];
  const doctorOps: AnyBulkWriteOperation<DoctorRecord>[] = [];

  for (const p of patients) {
    const expected = (doctorsOfPatient.get(String(p._id)) ?? []).sort();
    const actual = p.doctorIds.map(String).sort();
    const same = expected.length === actual.length && expected.every((id, i) => id === actual[i]);
    if (same && p.activeDoctorCount === expected.length) continue;
    note(`patient ${p.code}: doctorIds/count ${actual.length}/${p.activeDoctorCount} → ${expected.length}`);
    patientOps.push({
      updateOne: {
        filter: { _id: p._id },
        update: {
          $set: {
            doctorIds: expected.map((id) => new Types.ObjectId(id)),
            activeDoctorCount: expected.length,
          },
        },
      },
    });
  }
  for (const d of doctors) {
    const expected = patientsOfDoctor.get(String(d._id)) ?? 0;
    if (d.activePatientCount === expected) continue;
    note(`doctor ${d.code}: activePatientCount ${d.activePatientCount} → ${expected}`);
    doctorOps.push({
      updateOne: { filter: { _id: d._id }, update: { $set: { activePatientCount: expected } } },
    });
  }
  if (orphans.length > 0) note(`${orphans.length} ACTIVE assignment(s) point at a deleted patient or doctor`);

  if (fix) {
    if (orphans.length > 0) {
      await AssignmentModel.updateMany(
        { _id: { $in: orphans.map((o) => o._id) }, status: 'ACTIVE' },
        { $set: { status: 'ENDED', endedAt: new Date(), endReason: 'PATIENT_DELETED' } },
      ).exec();
    }
    if (patientOps.length > 0) await PatientModel.bulkWrite(patientOps, { ordered: false });
    if (doctorOps.length > 0) await DoctorModel.bulkWrite(doctorOps, { ordered: false });
  }

  return {
    fixed: fix,
    patientsChecked: patients.length,
    doctorsChecked: doctors.length,
    orphanAssignments: orphans.length,
    patientDrift: patientOps.length,
    doctorDrift: doctorOps.length,
    samples,
  };
}
