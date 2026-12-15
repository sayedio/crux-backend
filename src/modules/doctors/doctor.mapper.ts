import type {
  DoctorDto,
  DoctorListItemDto,
  DoctorOptionDto,
  DoctorSummary,
  TaxonomyRef,
  UserRef,
} from '@/shared';
import type { DoctorListRecord, DoctorSummaryRecord } from './doctor.repository';
import type { DoctorRecord } from './doctor.model';

export type LabelMap = ReadonlyMap<string, string>;

export const taxonomyRef = (key: string, labels: LabelMap): TaxonomyRef => ({
  key,
  label: labels.get(key) ?? key,
});

export const toDoctorSummary = (d: DoctorSummaryRecord, labels: LabelMap): DoctorSummary => ({
  id: String(d._id),
  code: d.code,
  name: d.name,
  specialization: taxonomyRef(d.specialization, labels),
});

export const toDoctorListItem = (d: DoctorListRecord, labels: LabelMap): DoctorListItemDto => ({
  ...toDoctorSummary(d, labels),
  hospital: d.hospital,
  phone: d.phone,
  email: d.email,
  status: d.status,
  activePatientCount: d.activePatientCount,
  createdAt: d.createdAt.toISOString(),
});

export const toDoctorDto = (
  d: DoctorRecord,
  labels: LabelMap,
  refs: { createdBy: UserRef | null; updatedBy: UserRef | null },
): DoctorDto => ({
  ...toDoctorListItem(d, labels),
  version: d.version,
  updatedAt: d.updatedAt.toISOString(),
  createdBy: refs.createdBy,
  updatedBy: refs.updatedBy,
});

export const toDoctorOption = (
  d: DoctorSummaryRecord & Pick<DoctorRecord, 'hospital' | 'activePatientCount'>,
  labels: LabelMap,
): DoctorOptionDto => ({
  ...toDoctorSummary(d, labels),
  hospital: d.hospital,
  activePatientCount: d.activePatientCount,
});
