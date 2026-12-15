import { z } from 'zod';
import { TAXONOMY_TYPES } from '../enums';
import { objectId } from './common.schema';

export const taxonomyKey = z
  .string()
  .min(2)
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, { error: 'Use lowercase letters, numbers and single hyphens' });

const taxonomyFields = {
  label: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).nullable(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
};

export const createTaxonomySchema = z.strictObject({
  type: z.enum(TAXONOMY_TYPES),
  key: taxonomyKey,
  label: taxonomyFields.label,
  description: taxonomyFields.description.optional(),
  isActive: taxonomyFields.isActive.default(true),
  sortOrder: taxonomyFields.sortOrder.default(0),
});
export type CreateTaxonomyInput = z.output<typeof createTaxonomySchema>;

/** `key` and `type` are immutable and therefore not accepted. */
export const updateTaxonomySchema = z
  .strictObject(taxonomyFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: 'Change at least one field' });
export type UpdateTaxonomyInput = z.output<typeof updateTaxonomySchema>;

export const taxonomyIdParams = z.object({ taxonomyId: objectId });

export const listTaxonomiesQuerySchema = z.object({
  type: z.enum(TAXONOMY_TYPES).optional(),
  includeInactive: z.stringbool().default(false),
});
export type ListTaxonomiesQuery = z.output<typeof listTaxonomiesQuerySchema>;
