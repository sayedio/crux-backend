import type { ClientSession, Types } from 'mongoose';
import type { EndReason } from '@/shared';
import { AssignmentModel, type AssignmentRecord } from './assignment.model';

export const assignmentRepository = {
  findActive: (doctorId: Types.ObjectId, patientId: Types.ObjectId, session?: ClientSession) =>
    AssignmentModel.findOne({ doctorId, patientId, status: 'ACTIVE' })
      .session(session ?? null)
      .lean<AssignmentRecord>()
      .exec(),

  async insertActive(
    doctorId: Types.ObjectId,
    patientId: Types.ObjectId,
    assignedBy: Types.ObjectId,
    session: ClientSession,
  ): Promise<AssignmentRecord> {
    const [doc] = await AssignmentModel.create([{ doctorId, patientId, assignedBy, status: 'ACTIVE' }], {
      session,
    });
    if (!doc) throw new Error('Assignment insert returned no document');
    return doc.toObject() as AssignmentRecord;
  },

  /** Ends the ACTIVE row of one pair; null when there is none. */
  endActive: (
    doctorId: Types.ObjectId,
    patientId: Types.ObjectId,
    endedBy: Types.ObjectId,
    reason: EndReason,
    session: ClientSession,
  ) =>
    AssignmentModel.findOneAndUpdate(
      { doctorId, patientId, status: 'ACTIVE' },
      { $set: { status: 'ENDED', endedAt: new Date(), endedBy, endReason: reason } },
      { returnDocument: 'after', session },
    )
      .lean<AssignmentRecord>()
      .exec(),

  /** Ends every ACTIVE row of a patient; returns the rows as they were before ending. */
  async endAllForPatient(
    patientId: Types.ObjectId,
    endedBy: Types.ObjectId,
    reason: EndReason,
    session: ClientSession,
  ): Promise<AssignmentRecord[]> {
    const active = await AssignmentModel.find({ patientId, status: 'ACTIVE' })
      .session(session)
      .lean<AssignmentRecord[]>()
      .exec();
    if (active.length === 0) return [];
    const endedAt = new Date();
    await AssignmentModel.updateMany(
      { _id: { $in: active.map((a) => a._id) }, status: 'ACTIVE' },
      { $set: { status: 'ENDED', endedAt, endedBy, endReason: reason } },
      { session },
    ).exec();
    return active.map((a) => ({ ...a, status: 'ENDED', endedAt, endedBy, endReason: reason }));
  },

  /** A patient's history, newest first (capped: a patient has at most 10 active + their ended rows). */
  listForPatient: (patientId: Types.ObjectId, limit = 100) =>
    AssignmentModel.find({ patientId })
      .sort({ assignedAt: -1, _id: -1 })
      .limit(limit)
      .lean<AssignmentRecord[]>()
      .exec(),

  countActive: () => AssignmentModel.countDocuments({ status: 'ACTIVE' }).exec(),
};
