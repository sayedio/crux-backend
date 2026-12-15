import { TZDate } from '@date-fns/tz';
import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  endOfDay,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
} from 'date-fns';
import { LIMITS } from '@/config/constants';
import { AppError } from '@/core/errors/app-error';
import { ERROR_CODES, type TrendInterval } from '@/shared';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Date-only values are whole days in `tz`; full ISO instants are used as given. */
function boundary(value: string, edge: 'start' | 'end', tz: string): Date {
  if (!DATE_ONLY.test(value)) return new Date(value);
  const [y = 0, m = 1, d = 1] = value.split('-').map(Number);
  return edge === 'start'
    ? new TZDate(y, m - 1, d, 0, 0, 0, 0, tz)
    : new TZDate(y, m - 1, d, 23, 59, 59, 999, tz);
}

const rangeError = (message: string) =>
  AppError.unprocessable(message, ERROR_CODES.INVALID_DATE_RANGE, [
    { location: 'query', field: 'to', message, code: 'invalid_range' },
  ]);

export interface ResolvedRange {
  from: Date;
  to: Date;
}

/**
 * Resolves optional `from`/`to` into a validated range. Defaults to the last 30 calendar days in `tz`
 * (today included). Throws 422 INVALID_DATE_RANGE for reversed or too wide (> 5 years) ranges.
 */
export function resolveRange(
  q: { from?: string | undefined; to?: string | undefined },
  tz: string,
  now: Date = new Date(),
): ResolvedRange {
  const to = q.to ? boundary(q.to, 'end', tz) : endOfDay(new TZDate(now, tz));
  const from = q.from ? boundary(q.from, 'start', tz) : startOfDay(subDays(new TZDate(to, tz), 29));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()))
    throw rangeError('Enter a valid date range.');
  if (from > to) throw rangeError('"To" must not be before "from".');
  if (addYears(new TZDate(from, tz), LIMITS.MAX_RANGE_YEARS) < to) {
    throw rangeError(`The date range can span at most ${LIMITS.MAX_RANGE_YEARS} years.`);
  }
  return { from: new Date(from.getTime()), to: new Date(to.getTime()) };
}

/** The equal-length window immediately before `range` (for "vs previous period" deltas). */
export function previousRange(range: ResolvedRange): { from: Date; toExclusive: Date } {
  const length = range.to.getTime() - range.from.getTime() + 1;
  return { from: new Date(range.from.getTime() - length), toExclusive: range.from };
}

const startOf = (d: TZDate, interval: TrendInterval): TZDate =>
  interval === 'day'
    ? startOfDay(d)
    : interval === 'week'
      ? startOfWeek(d, { weekStartsOn: 1 })
      : startOfMonth(d);
const step = (d: TZDate, interval: TrendInterval): TZDate =>
  interval === 'day' ? addDays(d, 1) : interval === 'week' ? addWeeks(d, 1) : addMonths(d, 1);

/** `YYYY-MM-DD` of a bucket start as seen in `tz`. */
export const bucketLabel = (d: Date, tz: string): string => format(new TZDate(d, tz), 'yyyy-MM-dd');

/**
 * Every bucket label from the bucket containing `from` to the one containing `to`, in `tz`
 * (DST-safe local arithmetic). Weeks start on Monday, matching Mongo's `$dateTrunc` `startOfWeek: 'monday'`.
 */
export function bucketLabels(range: ResolvedRange, interval: TrendInterval, tz: string): string[] {
  const labels: string[] = [];
  const last = new TZDate(range.to, tz);
  for (let cur = startOf(new TZDate(range.from, tz), interval); cur <= last; cur = step(cur, interval)) {
    labels.push(format(cur, 'yyyy-MM-dd'));
    if (labels.length > LIMITS.MAX_TREND_BUCKETS) {
      throw rangeError(
        `That range would produce more than ${LIMITS.MAX_TREND_BUCKETS} data points. Choose a shorter range or a larger interval.`,
      );
    }
  }
  return labels;
}
