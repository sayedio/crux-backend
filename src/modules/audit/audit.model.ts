import { model, Schema, type Types } from 'mongoose';
import { env } from '@/config/env';
import type { Role } from '@/shared';

export const AUDIT_ENTITY_TYPES = ['USER', 'DOCTOR', 'PATIENT', 'ASSIGNMENT', 'TAXONOMY', 'SESSION'] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export interface AuditChange {
  field: string;
  from: unknown;
  to: unknown;
}

export interface AuditLogRecord {
  _id: Types.ObjectId;
  actorId: Types.ObjectId | null;
  actorRole: Role | null;
  action: string;
  entityType: AuditEntityType;
  entityId: Types.ObjectId | null;
  entityCode: string | null;
  summary: string;
  changes: AuditChange[];
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: Date;
}

/** Append-only activity trail. Never updated; expires via the TTL index on `createdAt`. */
const auditLogSchema = new Schema<AuditLogRecord>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, default: null },
    action: { type: String, required: true },
    entityType: { type: String, enum: AUDIT_ENTITY_TYPES, required: true },
    entityId: { type: Schema.Types.ObjectId, default: null },
    entityCode: { type: String, default: null },
    summary: { type: String, required: true, maxlength: 500 },
    changes: {
      type: [{ _id: false, field: String, from: Schema.Types.Mixed, to: Schema.Types.Mixed }],
      default: [],
    },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
    requestId: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

auditLogSchema.index(
  { createdAt: 1 },
  { name: 'ttl_created', expireAfterSeconds: env.AUDIT_LOG_RETENTION_DAYS * 86_400 },
);
auditLogSchema.index({ entityType: 1, entityId: 1, _id: -1 }, { name: 'entity_history' });
auditLogSchema.index({ actorId: 1, _id: -1 }, { name: 'actor_history' });

export const AuditLogModel = model<AuditLogRecord>('AuditLog', auditLogSchema);
