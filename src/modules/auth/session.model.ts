import { model, Schema, type Types } from 'mongoose';
import { SESSION_REVOKE_REASONS, type SessionRevokeReason } from '@/shared';

export interface SessionRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  /** SHA-256 hex of the opaque refresh token. The raw token is never stored. */
  tokenHash: string;
  familyId: string;
  userAgent: string;
  ip: string;
  rememberMe: boolean;
  expiresAt: Date;
  lastUsedAt: Date;
  revokedAt: Date | null;
  revokedReason: SessionRevokeReason | null;
  replacedBySessionId: Types.ObjectId | null;
  createdAt: Date;
}

const sessionSchema = new Schema<SessionRecord>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true },
    familyId: { type: String, required: true },
    userAgent: { type: String, default: '', maxlength: 512 },
    ip: { type: String, default: '' },
    rememberMe: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
    lastUsedAt: { type: Date, required: true, default: () => new Date() },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, enum: [...SESSION_REVOKE_REASONS, null], default: null },
    replacedBySessionId: { type: Schema.Types.ObjectId, ref: 'Session', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

sessionSchema.index({ tokenHash: 1 }, { name: 'uniq_token_hash', unique: true });
sessionSchema.index({ userId: 1, revokedAt: 1 }, { name: 'user_active' });
sessionSchema.index({ familyId: 1 }, { name: 'family' });
sessionSchema.index({ expiresAt: 1 }, { name: 'ttl_expires', expireAfterSeconds: 0 });

export const SessionModel = model<SessionRecord>('Session', sessionSchema);
