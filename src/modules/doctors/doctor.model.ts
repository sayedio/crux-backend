import { model, Schema, type Types } from 'mongoose';
import { DOCTOR_STATUSES, type DoctorStatus } from '@/shared';
import { auditFieldsPlugin, type AuditFields } from '@/core/db/plugins/audit-fields.plugin';
import { softDeletePlugin, type SoftDeleteFields } from '@/core/db/plugins/soft-delete.plugin';

export interface DoctorRecord extends AuditFields, SoftDeleteFields {
  _id: Types.ObjectId;
  code: string;
  name: string;
  nameSortKey: string;
  specialization: string;
  hospital: string;
  hospitalKey: string;
  phone: string;
  email: string;
  status: DoctorStatus;
  /** Denormalized. Written ONLY by the assignments service, inside a transaction. */
  activePatientCount: number;
  searchTokens?: string[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const doctorSchema = new Schema<DoctorRecord>(
  {
    code: { type: String, required: true, immutable: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    nameSortKey: { type: String, required: true },
    specialization: { type: String, required: true },
    hospital: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    hospitalKey: { type: String, required: true },
    phone: { type: String, required: true, match: /^\+[1-9]\d{7,14}$/ },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    status: { type: String, enum: DOCTOR_STATUSES, required: true, default: 'ACTIVE' },
    activePatientCount: { type: Number, required: true, default: 0, min: 0 },
    searchTokens: { type: [String], required: true, select: false },
    version: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, versionKey: false },
);
doctorSchema.plugin(softDeletePlugin);
doctorSchema.plugin(auditFieldsPlugin);

const live = { partialFilterExpression: { isDeleted: false } } as const;

doctorSchema.index({ code: 1 }, { name: 'uniq_code', unique: true });
doctorSchema.index({ email: 1 }, { name: 'uniq_email_live', unique: true, ...live });
doctorSchema.index({ createdAt: -1, _id: -1 }, { name: 'created_desc', ...live });
doctorSchema.index({ specialization: 1, createdAt: -1 }, { name: 'spec_created', ...live });
doctorSchema.index({ hospitalKey: 1, createdAt: -1 }, { name: 'hospital_created', ...live });
doctorSchema.index({ status: 1, createdAt: -1 }, { name: 'status_created', ...live });
doctorSchema.index({ nameSortKey: 1, _id: 1 }, { name: 'name_sort', ...live });
doctorSchema.index({ activePatientCount: -1, _id: 1 }, { name: 'patient_load', ...live });
doctorSchema.index({ searchTokens: 1 }, { name: 'search_tokens', ...live });

export const DoctorModel = model<DoctorRecord>('Doctor', doctorSchema);
