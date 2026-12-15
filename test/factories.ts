import { TaxonomyModel } from '@/modules/taxonomies/taxonomy.model';
import { TAXONOMY_SEED } from '@/modules/taxonomies/taxonomy.seed';
import type { TaxonomyType } from '@/shared';

export async function seedTaxonomies(): Promise<void> {
  const docs = (Object.keys(TAXONOMY_SEED) as TaxonomyType[]).flatMap((type) =>
    TAXONOMY_SEED[type].map(([key, label], i) => ({ type, key, label, sortOrder: i })),
  );
  await TaxonomyModel.insertMany(docs);
}

let counter = 0;
const next = () => ++counter;

export function doctorPayload(overrides: Record<string, unknown> = {}) {
  const n = next();
  return {
    name: `Doctor Number${n}`,
    specialization: 'cardiology',
    hospital: 'City Hospital',
    phone: `+88017${String(10_000_000 + n).slice(-8)}`,
    email: `doctor${n}@clinic.test`,
    ...overrides,
  };
}

export function patientPayload(overrides: Record<string, unknown> = {}) {
  const n = next();
  return {
    name: `Patient Number${n}`,
    dateOfBirth: '1990-05-01',
    gender: 'FEMALE',
    phone: `+88018${String(10_000_000 + n).slice(-8)}`,
    condition: 'asthma',
    ...overrides,
  };
}
