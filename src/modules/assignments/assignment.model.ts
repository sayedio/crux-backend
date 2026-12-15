import { model, Schema, type Types } from 'mongoose';
import { ASSIGNMENT_STATUSES, END_REASONS, type AssignmentStatus, type EndReason } from '@/shared';

export interface AssignmentRecord {
  _id: Types.ObjectId;
  doctorId: Types.ObjectId;
  patientId: Types.ObjectId;
  status: AssignmentStatus;
  assignedAt: Date;
  assignedBy: Types.ObjectId | null;
  endedAt: Date | null;
  endedBy: Types.ObjectId | null;
  endReason: EndReason | null;
  createdAt: Date;
  updatedAt: Date;
}

/** M:N junction with history. Rows are never deleted; ending one keeps the record. */
const assignmentSchema = new Schema<AssignmentRecord>(
  {
    doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
    patientId: { type: Schema.Types.ObjectId, ref: 'Patient', required: true },
    status: { type: String, enum: ASSIGNMENT_STATUSES, required: true, default: 'ACTIVE' },
    assignedAt: { type: Date, required: true, default: () => new Date() },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    endedAt: { type: Date, default: null },
    endedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    endReason: { type: String, enum: [...END_REASONS, null], default: null },
  },
  { timestamps: true, versionKey: false },
);

assignmentSchema.index(
  { doctorId: 1, patientId: 1 },
  { name: 'uniq_active_pair', unique: true, partialFilterExpression: { status: 'ACTIVE' } },
);
assignmentSchema.index({ patientId: 1, assignedAt: -1 }, { name: 'patient_history' });
assignmentSchema.index({ doctorId: 1, status: 1, assignedAt: -1 }, { name: 'doctor_active' });

export const AssignmentModel = model<AssignmentRecord>('Assignment', assignmentSchema);
