import type { Types } from 'mongoose';
import type { SessionRevokeReason } from '@/shared';
import { SessionModel, type SessionRecord } from './session.model';

export interface NewSession {
  userId: Types.ObjectId;
  tokenHash: string;
  familyId: string;
  userAgent: string;
  ip: string;
  rememberMe: boolean;
  expiresAt: Date;
}

export const sessionRepository = {
  async create(data: NewSession): Promise<SessionRecord> {
    const doc = await SessionModel.create({ ...data, lastUsedAt: new Date() });
    return doc.toObject() as SessionRecord;
  },

  findByTokenHash: (tokenHash: string) => SessionModel.findOne({ tokenHash }).lean<SessionRecord>().exec(),

  findById: (id: string | Types.ObjectId) => SessionModel.findById(id).lean<SessionRecord>().exec(),

  /**
   * Atomically claims a live session for rotation. Exactly one of several parallel requests wins;
   * the others get `null`.
   */
  claimForRotation: (id: Types.ObjectId) =>
    SessionModel.findOneAndUpdate(
      { _id: id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'ROTATED', lastUsedAt: new Date() } },
      { returnDocument: 'after' },
    )
      .lean<SessionRecord>()
      .exec(),

  setReplacedBy: (id: Types.ObjectId, replacedBy: Types.ObjectId) =>
    SessionModel.updateOne({ _id: id }, { $set: { replacedBySessionId: replacedBy } }).exec(),

  /** Revokes one session if it is still live. */
  revokeById: (id: Types.ObjectId | string, reason: SessionRevokeReason) =>
    SessionModel.updateOne(
      { _id: id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    ).exec(),

  revokeFamily: (familyId: string, reason: SessionRevokeReason) =>
    SessionModel.updateMany(
      { familyId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    ).exec(),

  revokeAllForUser: (
    userId: Types.ObjectId | string,
    reason: SessionRevokeReason,
    exceptSessionId?: Types.ObjectId | string,
  ) =>
    SessionModel.updateMany(
      { userId, revokedAt: null, ...(exceptSessionId && { _id: { $ne: exceptSessionId } }) },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    ).exec(),
};
