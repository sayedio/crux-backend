import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, { error: 'Invalid ID' });

export const page = z.coerce.number().int().min(1).max(10_000).default(1);
export const perPage = z.coerce.number().int().min(1).max(100).default(20);

/** Search term. Empty string means "no search". */
export const searchQ = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((v) => v || undefined);

const splitCsv = (s: string): string[] => [
  ...new Set(
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];

/** `?status=ACTIVE,ON_LEAVE` → ['ACTIVE','ON_LEAVE'] checked against an enum list. */
export const csv = <T extends readonly [string, ...string[]]>(values: T, max = 20) =>
  z
    .string()
    .transform(splitCsv)
    .pipe(z.array(z.enum(values)).max(max))
    .optional();

/** CSV of kebab-case keys (taxonomy keys, hospital keys). */
export const csvKeys = (max = 20) =>
  z
    .string()
    .transform(splitCsv)
    .pipe(z.array(z.string().regex(/^[a-z0-9-]{1,60}$/)).max(max))
    .optional();

/** Tz-aware instant, e.g. 2026-12-15T10:00:00Z or 2026-12-15T16:00:00+06:00. */
export const isoDateTime = z.iso.datetime({ offset: true });

/**
 * Filter boundary: either a tz-aware instant or a plain `YYYY-MM-DD` date.
 * A plain date used as "from" means start of that UTC day, as "to" means the end of that UTC day.
 */
export const filterDate = z.union([isoDateTime, z.iso.date()]);

export const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s().-]/g, ''))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, { error: 'Use international format, e.g. +8801712345678' }));

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, { error: 'Email is too long' })
  .pipe(z.email({ error: 'Enter a valid email address' }));

export const personName = z
  .string()
  .trim()
  .min(2, { error: 'Enter at least 2 characters' })
  .max(100, { error: 'Keep it under 100 characters' });

export const versionField = z.number().int().min(0);
export const versionQuery = z.object({ version: z.coerce.number().int().min(0) });

/** Refinement: `from` must not be after `to` (compares parsed instants/dates). */
export const dateOrder =
  <A extends string, B extends string>(from: A, to: B) =>
  (v: Partial<Record<A | B, string | undefined>>): boolean => {
    const a = v[from];
    const b = v[to];
    if (!a || !b) return true;
    return Date.parse(a) <= Date.parse(b);
  };

/** Refinement: `min` must not exceed `max`. */
export const minMax =
  <A extends string, B extends string>(min: A, max: B) =>
  (v: Partial<Record<A | B, number | undefined>>): boolean => {
    const a = v[min];
    const b = v[max];
    if (a === undefined || b === undefined) return true;
    return a <= b;
  };

const todayIso = (): string => new Date().toISOString().slice(0, 10);

/** Date in the past (not today/future) and age at most 130 years. */
export const isPastAndAgeOk = (value: string): boolean => {
  const today = todayIso();
  if (value >= today) return false;
  const limit = new Date();
  limit.setUTCFullYear(limit.getUTCFullYear() - 130);
  return value >= limit.toISOString().slice(0, 10);
};

/** Not in the future. One day of slack so users ahead of UTC can still enter "today". */
export const isNotFuture = (value: string): boolean => {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return value <= tomorrow;
};

export const idParam = (name: string) => z.object({ [name]: objectId });
