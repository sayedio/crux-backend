import { CACHE_TTL_SECONDS } from '@/config/constants';
import { cache, CACHE_NS, versionedKey } from '@/core/cache';
import {
  CARE_STATUSES,
  GENDERS,
  SEVERITIES,
  type DistributionDto,
  type DistributionQuery,
  type PatientsPerDoctorDto,
  type PatientsPerDoctorQuery,
  type SummaryDto,
  type SummaryQuery,
  type TrendDto,
  type TrendsQuery,
} from '@/shared';
import { loadDoctorSummaries } from '../doctors/doctor.summaries';
import { yearsAgo } from '../patients/patient.derived';
import { taxonomyService } from '../taxonomies/taxonomy.service';
import { analyticsRepository as repo } from './analytics.repository';
import { bucketLabel, bucketLabels, previousRange, resolveRange } from './analytics.range';

const TTL = CACHE_TTL_SECONDS.ANALYTICS;
const cached = async <T>(suffix: string, loader: () => Promise<T>): Promise<T> =>
  cache.wrap(await versionedKey(CACHE_NS.analytics, suffix), TTL, loader);

const round = (n: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

async function summary(query: SummaryQuery): Promise<SummaryDto> {
  // Summary windows are whole UTC days.
  const range = resolveRange(query, 'UTC');
  return cached(`summary:${range.from.toISOString()}:${range.to.toISOString()}`, async () => {
    const prev = previousRange(range);
    const inRange = { $gte: range.from, $lte: range.to };
    const inPrev = { $gte: prev.from, $lt: prev.toExclusive };
    const [
      doctorsTotal,
      doctorsActive,
      doctorsOnLeave,
      doctorsNew,
      doctorsNewPrev,
      patientsTotal,
      patientsCritical,
      patientsUnassigned,
      patientsAdmitted,
      patientsNew,
      patientsNewPrev,
      activeAssignments,
    ] = await Promise.all([
      repo.doctors.count(),
      repo.doctors.count({ status: 'ACTIVE' }),
      repo.doctors.count({ status: 'ON_LEAVE' }),
      repo.doctors.count({ createdAt: inRange }),
      repo.doctors.count({ createdAt: inPrev }),
      repo.patients.count(),
      repo.patients.count({ severity: 'CRITICAL' }),
      repo.patients.count({ activeDoctorCount: 0 }),
      repo.patients.count({ careStatus: 'ADMITTED' }),
      // "New patients" = patients taken in (intake) during the window: the same measure the intake trend plots.
      repo.patients.count({ intakeDate: inRange }),
      repo.patients.count({ intakeDate: inPrev }),
      repo.assignments.countActive(),
    ]);
    return {
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      doctors: {
        total: doctorsTotal,
        active: doctorsActive,
        onLeave: doctorsOnLeave,
        newInRange: doctorsNew,
        newPrevRange: doctorsNewPrev,
      },
      patients: {
        total: patientsTotal,
        critical: patientsCritical,
        unassigned: patientsUnassigned,
        admitted: patientsAdmitted,
        newInRange: patientsNew,
        newPrevRange: patientsNewPrev,
      },
      assignments: {
        active: activeAssignments,
        avgPatientsPerDoctor: round(activeAssignments / Math.max(1, doctorsActive), 1),
      },
    };
  });
}

async function trends(query: TrendsQuery): Promise<TrendDto> {
  // Patient intake is a calendar date (stored as UTC midnight), so it is always bucketed on the calendar.
  // Doctor onboarding is an instant and is bucketed in the requested time zone.
  const tz = query.metric === 'patients' ? 'UTC' : query.tz;
  const range = resolveRange(query, tz);
  const labels = bucketLabels(range, query.interval, tz); // also enforces the bucket cap
  return cached(
    `trends:${query.metric}:${query.interval}:${tz}:${range.from.toISOString()}:${range.to.toISOString()}`,
    async () => {
      const rows = await repo.trend(query.metric, { $gte: range.from, $lte: range.to }, query.interval, tz);
      const counts = new Map(rows.map((r) => [bucketLabel(r._id, tz), r.count]));
      const points = labels.map((bucket) => ({ bucket, count: counts.get(bucket) ?? 0 }));
      return {
        metric: query.metric,
        interval: query.interval,
        timezone: tz,
        points,
        total: points.reduce((sum, p) => sum + p.count, 0),
      };
    },
  );
}

const WORKLOAD_BUCKETS: { from: number; label: PatientsPerDoctorDto['distribution'][number]['bucket'] }[] = [
  { from: 0, label: '0' },
  { from: 1, label: '1–5' },
  { from: 6, label: '6–10' },
  { from: 11, label: '11–20' },
  { from: 21, label: '21–50' },
  { from: 51, label: '51+' },
];

async function patientsPerDoctor(query: PatientsPerDoctorQuery): Promise<PatientsPerDoctorDto> {
  const specs = query.specialization ? [...query.specialization].sort() : undefined;
  return cached(`per-doctor:${query.limit}:${specs?.join(',') ?? '*'}`, async () => {
    const [top, histogram] = await Promise.all([
      repo.topDoctors(query.limit, specs),
      repo.workloadHistogram(specs),
    ]);
    const summaries = await loadDoctorSummaries(top.map((d) => d._id));
    const counts = new Map(histogram.map((h) => [h._id, h.count]));
    return {
      top: top.flatMap((d) => {
        const doctor = summaries.get(String(d._id));
        return doctor ? [{ doctor, activePatientCount: d.activePatientCount }] : [];
      }),
      distribution: WORKLOAD_BUCKETS.map((b) => ({ bucket: b.label, count: counts.get(b.from) ?? 0 })),
    };
  });
}

const prettify = (key: string): string =>
  key
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());

/** Age bands as [minAge, label], ascending. A band runs from its minAge up to the next band's minAge. */
const AGE_BANDS: [number, string][] = [
  [0, '0–12'],
  [13, '13–17'],
  [18, '18–29'],
  [30, '30–44'],
  [45, '45–59'],
  [60, '60–74'],
  [75, '75+'],
];

const MAX_ITEMS = 8;
const DAY_MS = 86_400_000;

type Row = { key: string; label: string; count: number };

/** Sorted desc, top 8 + a single "Other" (merged with a real "other" key if there is one). */
function topWithOther(rows: Row[]): Row[] {
  const sorted = [...rows].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const real = sorted.filter((r) => r.key !== 'other');
  const main = real.slice(0, MAX_ITEMS);
  const otherCount =
    real.slice(MAX_ITEMS).reduce((s, r) => s + r.count, 0) +
    (sorted.find((r) => r.key === 'other')?.count ?? 0);
  return otherCount > 0 ? [...main, { key: 'other', label: 'Other', count: otherCount }] : main;
}

/**
 * Patients per age band, computed on the date of birth so ages are exact (not calendar-year differences).
 * age >= a  <=>  born on or before (today - a years)  <=>  dob < (today - a years) + 1 day.
 */
async function ageRows(): Promise<Row[]> {
  const bound = (years: number): Date => new Date(yearsAgo(years).getTime() + DAY_MS);
  // Ascending DOB boundaries = descending ages: [oldest .. 75, 60, 45, 30, 18, 13, 0 (=today)]
  const minAges = AGE_BANDS.map(([min]) => min).reverse(); // 75, 60, 45, 30, 18, 13, 0
  const boundaries = [bound(200), ...minAges.slice(0, -1).map(bound), bound(0)];
  // bucket i spans [boundaries[i], boundaries[i+1]) = band whose minAge is minAges[i]
  const groups = await repo.patientsByDobBuckets(boundaries);
  const byLowerBound = new Map(groups.map((g) => [g._id === 'other' ? -1 : g._id.getTime(), g.count]));
  return AGE_BANDS.map(([min, label]) => {
    const i = minAges.indexOf(min);
    return { key: label, label, count: byLowerBound.get(boundaries[i]?.getTime() ?? -2) ?? 0 };
  }).filter((r) => r.count > 0);
}

async function distribution(query: DistributionQuery): Promise<DistributionDto> {
  return cached(`distribution:${query.dimension}`, async () => {
    let rows: Row[];
    let items: Row[];
    switch (query.dimension) {
      case 'condition':
      case 'specialization': {
        const isCondition = query.dimension === 'condition';
        const [groups, labels] = await Promise.all([
          isCondition ? repo.patientsGroupedBy('condition') : repo.doctorsGroupedBySpecialization(),
          taxonomyService.labelMap(isCondition ? 'CONDITION' : 'SPECIALIZATION'),
        ]);
        rows = groups.map((g) => ({ key: g._id, label: labels.get(g._id) ?? g._id, count: g.count }));
        items = topWithOther(rows);
        break;
      }
      case 'severity':
      case 'careStatus': {
        // natural order: severity ladder / care pathway
        const order: readonly string[] = query.dimension === 'severity' ? SEVERITIES : CARE_STATUSES;
        rows = (await repo.patientsGroupedBy(query.dimension))
          .map((g) => ({ key: g._id, label: prettify(g._id), count: g.count }))
          .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
        items = rows;
        break;
      }
      case 'gender': {
        rows = (await repo.patientsGroupedBy('gender')).map((g) => ({
          key: g._id,
          label: prettify(g._id),
          count: g.count,
        }));
        items = [...rows].sort(
          (a, b) => b.count - a.count || GENDERS.indexOf(a.key as never) - GENDERS.indexOf(b.key as never),
        );
        break;
      }
      case 'ageGroup': {
        rows = await ageRows(); // youngest → oldest
        items = rows;
        break;
      }
    }

    const total = rows.reduce((s, r) => s + r.count, 0);
    return {
      dimension: query.dimension,
      total,
      items: items.map((r) => ({ ...r, share: total === 0 ? 0 : round(r.count / total, 4) })),
    };
  });
}

export const analyticsService = { summary, trends, patientsPerDoctor, distribution };
