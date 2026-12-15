import type { Model } from 'mongoose';
import { CounterModel } from './counter.model';
import { SessionModel } from '@/modules/auth/session.model';
import { AuditLogModel } from '@/modules/audit/audit.model';
import { AssignmentModel } from '@/modules/assignments/assignment.model';
import { PatientModel } from '@/modules/patients/patient.model';
import { DoctorModel } from '@/modules/doctors/doctor.model';
import { TaxonomyModel } from '@/modules/taxonomies/taxonomy.model';
import { UserModel } from '@/modules/users/user.model';

/** Every Mongoose model in the app. Used by scripts (index sync) and tests. */
export function allModels(): Model<never>[] {
  return [
    CounterModel,
    UserModel,
    SessionModel,
    TaxonomyModel,
    DoctorModel,
    PatientModel,
    AssignmentModel,
    AuditLogModel,
  ] as unknown as Model<never>[];
}
