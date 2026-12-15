import { model, Schema, type Types } from 'mongoose';
import {
  BLOOD_GROUPS,
  CARE_STATUSES,
  GENDERS,
  SEVERITIES,
  type Address,
  type BloodGroup,
  type CareStatus,
  type Gender,
  type Severity,
} from '@/shared';
import { auditFieldsPlugin, type AuditFields } from '@/core/db/plugins/audit-fields.plugin';
import { softDeletePlugin, type SoftDeleteFields } from '@/core/db/plugins/soft-delete.plugin';

export interface PatientRecord extends AuditFields, SoftDeleteFields {
  _id: Types.ObjectId;
  code: string;
  name: string;
  nameSortKey: string;
  dateOfBirth: Date;
  gender: Gender;
  phone: string;
  email: string | null;
  bloodGroup: BloodGroup | null;
  address: Address | null;
  condition: string;
  severity: Severity;
  careStatus: CareStatus;
  intakeDate: Date;
  dischargedAt: Date | null;
  notes: string | null;
  /** Denormalized set of doctors with an ACTIVE assignment (max 10). Written ONLY by the assignments service. */
  doctorIds: Types.ObjectId[];
  /** Always equals doctorIds.length. Written ONLY by the assignments service. */
  activeDoctorCount: number;
  searchTokens?: string[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const addressSchema = new Schema<Address>(
  {
    line1: { type: String, trim: true, maxlength: 120 },
    city: { type: String, trim: true, maxlength: 120 },
    state: { type: String, trim: true, maxlength: 120 },
    postalCode: { type: String, trim: true, maxlength: 120 },
    country: { type: String, trim: true, maxlength: 120 },
  },
  { _id: false },
);

const patientSchema = new Schema<PatientRecord>(
  {
    code: { type: String, required: true, immutable: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    nameSortKey: { type: String, required: true },
    dateOfBirth: { type: Date, required: true },
    gender: { type: String, enum: GENDERS, required: true },
    phone: { type: String, required: true, match: /^\+[1-9]\d{7,14}$/ },
    email: { type: String, default: null, trim: true, lowercase: true, maxlength: 254 },
    bloodGroup: { type: String, enum: [...BLOOD_GROUPS, null], default: null },
    address: { type: addressSchema, default: null },
    condition: { type: String, required: true },
    severity: { type: String, enum: SEVERITIES, required: true, default: 'LOW' },
    careStatus: { type: String, enum: CARE_STATUSES, required: true, default: 'OUTPATIENT' },
    intakeDate: { type: Date, required: true, default: () => new Date() },
    dischargedAt: { type: Date, default: null },
    notes: { type: String, default: null, trim: true, maxlength: 2000 },
    doctorIds: {
      type: [Schema.Types.ObjectId],
      required: true,
      default: [],
      validate: (v: unknown[]) => v.length <= 10,
    },
    activeDoctorCount: { type: Number, required: true, default: 0, min: 0, max: 10 },
    searchTokens: { type: [String], required: true, select: false },
    version: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, versionKey: false },
);
patientSchema.plugin(softDeletePlugin);
patientSchema.plugin(auditFieldsPlugin);

const live = { partialFilterExpression: { isDeleted: false } } as const;

patientSchema.index({ code: 1 }, { name: 'uniq_code', unique: true });
patientSchema.index({ intakeDate: -1, _id: -1 }, { name: 'intake_desc', ...live });
patientSchema.index({ condition: 1, intakeDate: -1 }, { name: 'condition_intake', ...live });
patientSchema.index({ severity: 1, intakeDate: -1 }, { name: 'severity_intake', ...live });
patientSchema.index({ careStatus: 1, intakeDate: -1 }, { name: 'care_intake', ...live });
patientSchema.index({ doctorIds: 1, intakeDate: -1 }, { name: 'doctor_intake', ...live });
patientSchema.index({ activeDoctorCount: 1, intakeDate: -1 }, { name: 'unassigned_intake', ...live });
patientSchema.index({ nameSortKey: 1, _id: 1 }, { name: 'name_sort', ...live });
patientSchema.index({ searchTokens: 1 }, { name: 'search_tokens', ...live });
patientSchema.index({ createdAt: -1 }, { name: 'created_desc', ...live });

export const PatientModel = model<PatientRecord>('Patient', patientSchema);
