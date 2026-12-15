import type { TaxonomyDto } from '@/shared';
import type { TaxonomyRecord } from './taxonomy.model';

export const toTaxonomyDto = (t: TaxonomyRecord): TaxonomyDto => ({
  id: String(t._id),
  type: t.type,
  key: t.key,
  label: t.label,
  description: t.description ?? null,
  isActive: t.isActive,
  sortOrder: t.sortOrder,
});
