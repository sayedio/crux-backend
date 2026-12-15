import { z } from 'zod';
import { DISTRIBUTION_DIMENSIONS, TREND_INTERVALS, TREND_METRICS } from '../enums';
import { csvKeys, filterDate } from './common.schema';

const isValidIanaZone = (tz: string): boolean => {
  if (tz === 'UTC') return true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** Date-range ordering and width limits are enforced in the service (422 INVALID_DATE_RANGE). */
export const summaryQuerySchema = z.object({
  from: filterDate.optional(),
  to: filterDate.optional(),
});
export type SummaryQuery = z.output<typeof summaryQuerySchema>;

export const trendsQuerySchema = z.object({
  metric: z.enum(TREND_METRICS),
  interval: z.enum(TREND_INTERVALS).default('day'),
  from: filterDate.optional(),
  to: filterDate.optional(),
  tz: z.string().max(64).refine(isValidIanaZone, { error: 'Unknown IANA time zone' }).default('UTC'),
});
export type TrendsQuery = z.output<typeof trendsQuerySchema>;

export const patientsPerDoctorQuerySchema = z.object({
  limit: z.coerce.number().int().min(3).max(25).default(10),
  specialization: csvKeys(),
});
export type PatientsPerDoctorQuery = z.output<typeof patientsPerDoctorQuerySchema>;

export const distributionQuerySchema = z.object({ dimension: z.enum(DISTRIBUTION_DIMENSIONS) });
export type DistributionQuery = z.output<typeof distributionQuerySchema>;
