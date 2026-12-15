import { buildPatientSearchTokens, normalizeText } from '@/core/db/search';

/** `YYYY-MM-DD` → Date at 00:00 UTC. Date-only fields are stored as UTC midnight. */
export const dateOnlyToDate = (s: string): Date => new Date(`${s}T00:00:00.000Z`);
export const dateToDateOnly = (d: Date): string => d.toISOString().slice(0, 10);
export const todayDateOnly = (): string => new Date().toISOString().slice(0, 10);

export interface PatientDerivedInput {
  code: string;
  name: string;
  email?: string | null | undefined;
  phone: string;
}

export function derivePatientFields(p: PatientDerivedInput) {
  return {
    nameSortKey: normalizeText(p.name),
    searchTokens: buildPatientSearchTokens(p),
  };
}

/** Whole years between a date of birth and `now` (UTC). */
export function ageFromDob(dob: Date, now: Date = new Date()): number {
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < dob.getUTCMonth() ||
    (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() < dob.getUTCDate());
  if (beforeBirthday) age -= 1;
  return Math.max(0, age);
}

/** Date of birth boundary for "N years old today": someone who turns N today was born exactly N years ago. */
export function yearsAgo(years: number, now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
}
