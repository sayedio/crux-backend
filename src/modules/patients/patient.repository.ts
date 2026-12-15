import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { buildDateRange } from '@/core/db/date-range';
import { offsetPaginate } from '@/core/db/pagination';
import { searchFilter } from '@/core/db/search';
import type { ListDoctorPatientsQuery, ListPatientsQuery, PatientOptionsQuery } from '@/shared';
import { PATIENT_LIST_PROJECTION, PATIENT_SORT_SPECS } from './patient.constants';
import { yearsAgo } from './patient.derived';
import { PatientModel, type PatientRecord } from './patient.model';

export type PatientListRecord = Pick<
  PatientRecord,
  | '_id'
  | 'code'
  | 'name'
  | 'dateOfBirth'
  | 'gender'
  | 'phone'
  | 'condition'
  | 'severity'
  | 'careStatus'
  | 'intakeDate'
  | 'doctorIds'
  | 'activeDoctorCount'
>;
export type PatientSummaryRecord = Pick<PatientRecord, '_id' | 'code' | 'name'>;
export type PatientOptionRecord = Pick<
  PatientRecord,
  '_id' | 'code' | 'name' | 'dateOfBirth' | 'condition' | 'activeDoctorCount'
>;

export interface NewPatient {
  code: string;
  name: string;
  nameSortKey: string;
  dateOfBirth: Date;
  gender: PatientRecord['gender'];
  phone: string;
  email: string | null;
  bloodGroup: PatientRecord['bloodGroup'];
  address: PatientRecord['address'];
  condition: string;
  severity: PatientRecord['severity'];
  careStatus: PatientRecord['careStatus'];
  intakeDate: Date;
  dischargedAt: Date | null;
  notes: string | null;
  searchTokens: string[];
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
}

type PatientFilterInput = Omit<ListPatientsQuery, 'sort' | 'page' | 'perPage' | 'doctorId' | 'unassigned'> & {
  doctorId?: string | undefined;
  unassigned?: boolean | undefined;
};

/** Mongo filter for the patient list. Every clause maps to an index in DATABASE_DESIGN §4.4. */
export function buildPatientFilter(q: PatientFilterInput): QueryFilter<PatientRecord> {
  const intake = buildDateRange(q.intakeFrom, q.intakeTo);
  // age >= ageMin  ⇔  born on/before (today − ageMin years); age <= ageMax ⇔ born after (today − (ageMax+1) years)
  const dob: Record<string, Date> = {};
  if (q.ageMin !== undefined) dob.$lte = yearsAgo(q.ageMin);
  if (q.ageMax !== undefined) dob.$gt = yearsAgo(q.ageMax + 1);
  return {
    ...searchFilter(q.q),
    ...(q.condition?.length && { condition: { $in: q.condition } }),
    ...(q.severity?.length && { severity: { $in: q.severity } }),
    ...(q.careStatus?.length && { careStatus: { $in: q.careStatus } }),
    ...(q.gender?.length && { gender: { $in: q.gender } }),
    ...(q.doctorId && { doctorIds: new Types.ObjectId(q.doctorId) }),
    ...(q.unassigned && { activeDoctorCount: 0 }),
    ...(intake && { intakeDate: intake }),
    ...(Object.keys(dob).length > 0 && { dateOfBirth: dob }),
  } as QueryFilter<PatientRecord>;
}

const toListInput = (q: ListPatientsQuery | ListDoctorPatientsQuery, doctorId?: string) => ({
  ...q,
  ...(doctorId !== undefined && { doctorId }),
});

export const patientRepository = {
  findById: (id: string) => PatientModel.findById(id).lean<PatientRecord>().exec(),

  findByIdInSession: (id: Types.ObjectId | string, session: ClientSession) =>
    PatientModel.findById(id).session(session).lean<PatientRecord>().exec(),

  /** Soft-deleted patients included (assignment history keeps showing them). */
  findSummariesByIds: (ids: Types.ObjectId[]) =>
    ids.length === 0
      ? Promise.resolve([] as PatientSummaryRecord[])
      : PatientModel.find({ _id: { $in: ids } }, { code: 1, name: 1 })
          .setOptions({ withDeleted: true })
          .lean<PatientSummaryRecord[]>()
          .exec(),

  async findDoctorIds(id: string): Promise<Types.ObjectId[]> {
    const p = await PatientModel.findById(id, { doctorIds: 1 })
      .lean<Pick<PatientRecord, 'doctorIds'>>()
      .exec();
    return p?.doctorIds ?? [];
  },

  list: (q: ListPatientsQuery) =>
    offsetPaginate<PatientRecord, PatientListRecord>(PatientModel, buildPatientFilter(q), {
      sort: PATIENT_SORT_SPECS[q.sort],
      page: q.page,
      perPage: q.perPage,
      projection: PATIENT_LIST_PROJECTION,
    }),

  listForDoctor: (doctorId: string, q: ListDoctorPatientsQuery) =>
    offsetPaginate<PatientRecord, PatientListRecord>(
      PatientModel,
      buildPatientFilter(toListInput(q, doctorId)),
      {
        sort: PATIENT_SORT_SPECS[q.sort],
        page: q.page,
        perPage: q.perPage,
        projection: PATIENT_LIST_PROJECTION,
      },
    ),

  options(q: PatientOptionsQuery) {
    const filter = {
      ...searchFilter(q.q),
      ...(q.excludeDoctorId && { doctorIds: { $ne: new Types.ObjectId(q.excludeDoctorId) } }),
    } as QueryFilter<PatientRecord>;
    return PatientModel.find(filter, { code: 1, name: 1, dateOfBirth: 1, condition: 1, activeDoctorCount: 1 })
      .sort({ nameSortKey: 1, _id: 1 })
      .limit(q.limit)
      .lean<PatientOptionRecord[]>()
      .exec();
  },

  async create(data: NewPatient, session: ClientSession): Promise<Types.ObjectId> {
    const [doc] = await PatientModel.create([data], { session });
    if (!doc) throw new Error('Patient insert returned no document');
    return doc._id;
  },

  /** Optimistic-concurrency update. Returns null if the doc is gone or `version` is stale. */
  updateVersioned: (id: string, version: number, set: Record<string, unknown>) =>
    PatientModel.findOneAndUpdate(
      { _id: id, version },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: 'after' },
    )
      .select('-searchTokens')
      .lean<PatientRecord>()
      .exec(),

  /** Soft delete with version check; also zeroes the denormalized assignment fields (done in the same tx). */
  softDeleteVersioned: (id: string, version: number, deletedBy: Types.ObjectId, session: ClientSession) =>
    PatientModel.findOneAndUpdate(
      { _id: id, version },
      {
        $set: {
          isDeleted: true,
          deletedAt: new Date(),
          deletedBy,
          updatedBy: deletedBy,
          doctorIds: [],
          activeDoctorCount: 0,
        },
        $inc: { version: 1 },
      },
      { returnDocument: 'after', session },
    )
      .select('-searchTokens')
      .lean<PatientRecord>()
      .exec(),

  /**
   * Writer: assignments service only. Adds the doctor atomically, enforcing the 10-doctor cap and
   * "not already linked" in the filter. Returns false when no document matched.
   */
  async linkDoctor(
    patientId: Types.ObjectId,
    doctorId: Types.ObjectId,
    session: ClientSession,
  ): Promise<boolean> {
    const res = await PatientModel.updateOne(
      { _id: patientId, activeDoctorCount: { $lt: 10 }, doctorIds: { $ne: doctorId } },
      { $addToSet: { doctorIds: doctorId }, $inc: { activeDoctorCount: 1 } },
      { session },
    ).exec();
    return res.modifiedCount === 1;
  },

  /** Writer: assignments service only. */
  async unlinkDoctor(
    patientId: Types.ObjectId,
    doctorId: Types.ObjectId,
    session: ClientSession,
  ): Promise<boolean> {
    const res = await PatientModel.updateOne(
      { _id: patientId, doctorIds: doctorId },
      { $pull: { doctorIds: doctorId }, $inc: { activeDoctorCount: -1 } },
      { session },
    ).exec();
    return res.modifiedCount === 1;
  },

  countByCondition: (key: string) => PatientModel.countDocuments({ condition: key }).exec(),
};
