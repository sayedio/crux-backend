import { expect } from 'vitest';
import { AssignmentModel } from '@/modules/assignments/assignment.model';
import { DoctorModel } from '@/modules/doctors/doctor.model';
import { PatientModel } from '@/modules/patients/patient.model';

/**
 * The denormalized fields must always equal what the assignments collection says (DATABASE_DESIGN §7):
 *   patient.doctorIds / activeDoctorCount  ==  ACTIVE assignments of that patient
 *   doctor.activePatientCount              ==  ACTIVE assignments of that doctor
 * and no deleted patient or doctor may have active links.
 */
export async function expectCounterInvariants(): Promise<void> {
  const active = await AssignmentModel.find({ status: 'ACTIVE' }).lean();
  const byPatient = new Map<string, string[]>();
  const byDoctor = new Map<string, number>();
  for (const a of active) {
    byPatient.set(String(a.patientId), [...(byPatient.get(String(a.patientId)) ?? []), String(a.doctorId)]);
    byDoctor.set(String(a.doctorId), (byDoctor.get(String(a.doctorId)) ?? 0) + 1);
  }

  const patients = await PatientModel.find({}).setOptions({ withDeleted: true }).lean();
  for (const p of patients) {
    const expected = (byPatient.get(String(p._id)) ?? []).sort();
    expect(p.doctorIds.map(String).sort(), `doctorIds of ${p.code}`).toEqual(expected);
    expect(p.activeDoctorCount, `activeDoctorCount of ${p.code}`).toBe(expected.length);
    expect(p.activeDoctorCount).toBeLessThanOrEqual(10);
    if (p.isDeleted) expect(expected, `deleted ${p.code} must have no active links`).toEqual([]);
  }

  const doctors = await DoctorModel.find({}).setOptions({ withDeleted: true }).lean();
  for (const d of doctors) {
    expect(d.activePatientCount, `activePatientCount of ${d.code}`).toBe(byDoctor.get(String(d._id)) ?? 0);
  }
}
