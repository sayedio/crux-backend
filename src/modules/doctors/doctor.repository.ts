import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { buildDateRange, buildNumberRange } from '@/core/db/date-range';
import { offsetPaginate } from '@/core/db/pagination';
import { searchFilter } from '@/core/db/search';
import type { DoctorOptionsQuery, ListDoctorsQuery } from '@/shared';
import { DOCTOR_LIST_PROJECTION, DOCTOR_SORT_SPECS, DOCTOR_SUMMARY_PROJECTION } from './doctor.constants';
import { DoctorModel, type DoctorRecord } from './doctor.model';

export type DoctorListRecord = Pick<
  DoctorRecord,
  | '_id'
  | 'code'
  | 'name'
  | 'specialization'
  | 'hospital'
  | 'phone'
  | 'email'
  | 'status'
  | 'activePatientCount'
  | 'createdAt'
>;
export type DoctorSummaryRecord = Pick<DoctorRecord, '_id' | 'code' | 'name' | 'specialization'>;

export interface NewDoctor {
  code: string;
  name: string;
  nameSortKey: string;
  specialization: string;
  hospital: string;
  hospitalKey: string;
  phone: string;
  email: string;
  status: DoctorRecord['status'];
  searchTokens: string[];
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
}

/** Mongo filter for the doctor list. Every clause maps to an index in DATABASE_DESIGN §4.3. */
export function buildDoctorFilter(q: ListDoctorsQuery): QueryFilter<DoctorRecord> {
  const createdAt = buildDateRange(q.createdFrom, q.createdTo);
  const load = buildNumberRange(q.minPatients, q.maxPatients);
  return {
    ...searchFilter(q.q),
    ...(q.specialization?.length && { specialization: { $in: q.specialization } }),
    ...(q.hospital?.length && { hospitalKey: { $in: q.hospital } }),
    ...(q.status?.length && { status: { $in: q.status } }),
    ...(createdAt && { createdAt }),
    ...(load && { activePatientCount: load }),
  } as QueryFilter<DoctorRecord>;
}

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

export const doctorRepository = {
  findById: (id: string) => DoctorModel.findById(id).lean<DoctorRecord>().exec(),

  findByIdInSession: (id: Types.ObjectId, session: ClientSession) =>
    DoctorModel.findById(id).session(session).lean<DoctorRecord>().exec(),

  /** Summaries for many doctors in ONE query (no N+1, no populate). */
  findSummariesByIds: (ids: Types.ObjectId[], opts: { withDeleted?: boolean } = {}) =>
    ids.length === 0
      ? Promise.resolve([] as DoctorSummaryRecord[])
      : DoctorModel.find({ _id: { $in: ids } }, DOCTOR_SUMMARY_PROJECTION)
          .setOptions({ withDeleted: opts.withDeleted === true })
          .lean<DoctorSummaryRecord[]>()
          .exec(),

  async countByIds(ids: Types.ObjectId[]): Promise<number> {
    return DoctorModel.countDocuments({ _id: { $in: ids } }).exec();
  },

  list: (q: ListDoctorsQuery) =>
    offsetPaginate<DoctorRecord, DoctorListRecord>(DoctorModel, buildDoctorFilter(q), {
      sort: DOCTOR_SORT_SPECS[q.sort],
      page: q.page,
      perPage: q.perPage,
      projection: DOCTOR_LIST_PROJECTION,
    }),

  /** Picker data: name-sorted, never INACTIVE, optionally excluding some ids. */
  options(q: DoctorOptionsQuery, excludeIds: Types.ObjectId[]) {
    const filter = {
      ...searchFilter(q.q),
      status: { $in: ['ACTIVE', 'ON_LEAVE'] },
      ...(excludeIds.length > 0 && { _id: { $nin: excludeIds } }),
    } as QueryFilter<DoctorRecord>;
    return DoctorModel.find(filter, { ...DOCTOR_SUMMARY_PROJECTION, hospital: 1, activePatientCount: 1 })
      .sort({ nameSortKey: 1, _id: 1 })
      .limit(q.limit)
      .lean<(DoctorSummaryRecord & Pick<DoctorRecord, 'hospital' | 'activePatientCount'>)[]>()
      .exec();
  },

  async create(data: NewDoctor): Promise<DoctorRecord> {
    const doc = await DoctorModel.create(data);
    const { searchTokens: _omit, ...rest } = doc.toObject() as DoctorRecord;
    return rest;
  },

  /** Optimistic-concurrency update. Returns null if the doc is gone or `version` is stale. */
  updateVersioned: (id: string, version: number, set: Record<string, unknown>) =>
    DoctorModel.findOneAndUpdate(
      { _id: id, version },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: 'after' },
    )
      .select('-searchTokens')
      .lean<DoctorRecord>()
      .exec(),

  /** Soft delete; only succeeds with a matching version AND no active patients. */
  softDeleteVersioned: (id: string, version: number, deletedBy: Types.ObjectId) =>
    DoctorModel.findOneAndUpdate(
      { _id: id, version, activePatientCount: 0 },
      {
        $set: { isDeleted: true, deletedAt: new Date(), deletedBy, updatedBy: deletedBy },
        $inc: { version: 1 },
      },
      { returnDocument: 'after' },
    )
      .select('-searchTokens')
      .lean<DoctorRecord>()
      .exec(),

  /** Writer: assignments service only. */
  adjustPatientCount: (id: Types.ObjectId, by: 1 | -1, session: ClientSession) =>
    DoctorModel.updateOne({ _id: id }, { $inc: { activePatientCount: by } }, { session }).exec(),

  /** Writer: assignments service only (bulk decrement when a patient is deleted). */
  bulkAdjustPatientCount: (adjustments: { id: Types.ObjectId; by: number }[], session: ClientSession) =>
    adjustments.length === 0
      ? Promise.resolve()
      : DoctorModel.bulkWrite(
          adjustments.map((a) => ({
            updateOne: { filter: { _id: a.id }, update: { $inc: { activePatientCount: a.by } } },
          })),
          { session },
        ),

  countBySpecialization: (key: string) => DoctorModel.countDocuments({ specialization: key }).exec(),

  // ---- facets (grouped counts over live doctors) ----
  facetSpecializations: () =>
    DoctorModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$specialization', count: { $sum: 1 } } },
    ]).exec(),
  facetHospitals: () =>
    DoctorModel.aggregate<{ _id: { key: string; label: string }; count: number }>([
      { $group: { _id: { key: '$hospitalKey', label: '$hospital' }, count: { $sum: 1 } } },
    ]).exec(),
  facetStatuses: () =>
    DoctorModel.aggregate<{ _id: DoctorRecord['status']; count: number }>([
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]).exec(),

  oid,
};
