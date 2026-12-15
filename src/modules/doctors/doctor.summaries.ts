import type { Types } from 'mongoose';
import type { DoctorSummary } from '@/shared';
import { taxonomyService } from '../taxonomies/taxonomy.service';
import { toDoctorSummary } from './doctor.mapper';
import { doctorRepository } from './doctor.repository';

/** One query for the doctors + one cached label map. Used wherever a patient/assignment embeds doctors. */
export async function loadDoctorSummaries(
  ids: Types.ObjectId[],
  opts: { withDeleted?: boolean } = {},
): Promise<Map<string, DoctorSummary>> {
  const unique = [...new Map(ids.map((i) => [String(i), i])).values()];
  const docs = await doctorRepository.findSummariesByIds(unique, opts);
  const labels = await taxonomyService.labelMap(
    'SPECIALIZATION',
    docs.map((d) => d.specialization),
  );
  return new Map(docs.map((d) => [String(d._id), toDoctorSummary(d, labels)]));
}
