import { Schema, type Types } from 'mongoose';

export interface AuditFields {
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
}

/** Adds `createdBy` / `updatedBy` (ObjectId → users). Services set them explicitly. */
export function auditFieldsPlugin(schema: Schema): void {
  schema.add({
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  });
}
