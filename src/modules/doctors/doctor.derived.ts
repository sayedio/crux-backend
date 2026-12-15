import { buildDoctorSearchTokens, normalizeText, slugKey } from '@/core/db/search';

export interface DoctorDerivedInput {
  code: string;
  name: string;
  hospital: string;
  email: string;
  phone: string;
}

/** Fields computed from the user-editable ones. Recomputed on every create/update. */
export function deriveDoctorFields(d: DoctorDerivedInput) {
  return {
    nameSortKey: normalizeText(d.name),
    hospitalKey: slugKey(d.hospital),
    searchTokens: buildDoctorSearchTokens(d),
  };
}
