/**
 * Filter boundary parsing. A plain `YYYY-MM-DD` means the whole UTC day: start-of-day as a lower bound,
 * end-of-day as an upper bound. Full ISO instants are used as given.
 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function parseBoundary(value: string, edge: 'start' | 'end'): Date {
  if (DATE_ONLY.test(value)) {
    return new Date(`${value}T${edge === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`);
  }
  return new Date(value);
}

export interface DateRange {
  $gte?: Date;
  $lte?: Date;
}

export function buildDateRange(from: string | undefined, to: string | undefined): DateRange | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from && { $gte: parseBoundary(from, 'start') }),
    ...(to && { $lte: parseBoundary(to, 'end') }),
  };
}

export interface NumberRange {
  $gte?: number;
  $lte?: number;
}

export function buildNumberRange(min: number | undefined, max: number | undefined): NumberRange | undefined {
  if (min === undefined && max === undefined) return undefined;
  return { ...(min !== undefined && { $gte: min }), ...(max !== undefined && { $lte: max }) };
}
