import type { Types } from 'mongoose';
import type { TrendInterval } from '@/shared';
import { AssignmentModel } from '../assignments/assignment.model';
import { DoctorModel } from '../doctors/doctor.model';
import { PatientModel } from '../patients/patient.model';

export const analyticsRepository = {
  doctors: {
    count: (filter: Record<string, unknown> = {}) => DoctorModel.countDocuments(filter).exec(),
  },
  patients: {
    count: (filter: Record<string, unknown> = {}) => PatientModel.countDocuments(filter).exec(),
  },
  assignments: {
    countActive: () => AssignmentModel.countDocuments({ status: 'ACTIVE' }).exec(),
  },

  /** Buckets are computed by Mongo in `timezone`; gap-filling happens in the service. */
  trend(
    metric: 'patients' | 'doctors',
    range: { $gte: Date; $lte: Date },
    interval: TrendInterval,
    timezone: string,
  ): Promise<{ _id: Date; count: number }[]> {
    const field = metric === 'patients' ? '$intakeDate' : '$createdAt';
    const model = metric === 'patients' ? PatientModel : DoctorModel;
    const match = metric === 'patients' ? { intakeDate: range } : { createdAt: range };
    return (model as typeof PatientModel)
      .aggregate<{ _id: Date; count: number }>([
        { $match: match },
        {
          $group: {
            _id: {
              $dateTrunc: {
                date: field,
                unit: interval,
                timezone,
                ...(interval === 'week' && { startOfWeek: 'monday' }),
              },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .exec();
  },

  topDoctors(limit: number, specialization: string[] | undefined) {
    return DoctorModel.find(specialization?.length ? { specialization: { $in: specialization } } : {}, {
      code: 1,
      name: 1,
      specialization: 1,
      activePatientCount: 1,
    })
      .sort({ activePatientCount: -1, _id: 1 })
      .limit(limit)
      .lean<
        {
          _id: Types.ObjectId;
          code: string;
          name: string;
          specialization: string;
          activePatientCount: number;
        }[]
      >()
      .exec();
  },

  /** Doctors per workload bucket; `_id` is the bucket's lower bound. */
  workloadHistogram(specialization: string[] | undefined): Promise<{ _id: number; count: number }[]> {
    return DoctorModel.aggregate<{ _id: number; count: number }>([
      ...(specialization?.length ? [{ $match: { specialization: { $in: specialization } } }] : []),
      {
        $bucket: {
          groupBy: '$activePatientCount',
          boundaries: [0, 1, 6, 11, 21, 51, 1_000_000_000],
          output: { count: { $sum: 1 } },
        },
      },
    ]).exec();
  },

  patientsGroupedBy: (field: 'condition' | 'severity' | 'careStatus' | 'gender') =>
    PatientModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    ]).exec(),

  /** `boundaries` are ascending dates of birth; bucket `_id` is the lower boundary (or 'other'). */
  patientsByDobBuckets: (boundaries: Date[]) =>
    PatientModel.aggregate<{ _id: Date | 'other'; count: number }>([
      {
        $bucket: {
          groupBy: '$dateOfBirth',
          boundaries,
          default: 'other',
          output: { count: { $sum: 1 } },
        },
      },
    ]).exec(),

  doctorsGroupedBySpecialization: () =>
    DoctorModel.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$specialization', count: { $sum: 1 } } },
    ]).exec(),
};
