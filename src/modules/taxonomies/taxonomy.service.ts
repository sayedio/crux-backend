import { Types } from 'mongoose';
import { CACHE_TTL_SECONDS } from '@/config/constants';
import { cache, CACHE_NS, versionedKey } from '@/core/cache';
import { isDuplicateKeyError } from '@/core/db/mongo-errors';
import { AppError } from '@/core/errors/app-error';
import { eventBus } from '@/core/events/event-bus';
import {
  ERROR_CODES,
  type CreateTaxonomyInput,
  type ListTaxonomiesQuery,
  type TaxonomyDto,
  type TaxonomyType,
  type UpdateTaxonomyInput,
} from '@/shared';
import type { Actor } from '../auth/auth.types';
import { doctorRepository } from '../doctors/doctor.repository';
import { toTaxonomyDto } from './taxonomy.mapper';
import type { TaxonomyRecord } from './taxonomy.model';
import { taxonomyRepository } from './taxonomy.repository';

const notFound = () => AppError.notFound('Taxonomy entry not found.', ERROR_CODES.TAXONOMY_NOT_FOUND);

/** How many live records reference this key. Patients (conditions) register themselves in `usageCounters`. */
const usageCounters: Partial<Record<TaxonomyType, (key: string) => Promise<number>>> = {
  SPECIALIZATION: (key) => doctorRepository.countBySpecialization(key),
};
export function registerTaxonomyUsage(type: TaxonomyType, counter: (key: string) => Promise<number>): void {
  usageCounters[type] = counter;
}

async function list(query: ListTaxonomiesQuery): Promise<TaxonomyDto[]> {
  const key = await versionedKey(CACHE_NS.taxonomies, `list:${query.type ?? 'all'}:${query.includeInactive}`);
  return cache.wrap(key, CACHE_TTL_SECONDS.TAXONOMIES, async () =>
    (await taxonomyRepository.list({ type: query.type, includeInactive: query.includeInactive })).map(
      toTaxonomyDto,
    ),
  );
}

async function loadLabels(type: TaxonomyType): Promise<Record<string, string>> {
  const all = await taxonomyRepository.list({ type, includeInactive: true });
  return Object.fromEntries(all.map((t) => [t.key, t.label]));
}

/**
 * key → label for a type (inactive entries included, so existing records keep their label).
 * Cached; if a requested key is missing from a (possibly stale) cached copy it is reloaded once.
 */
async function labelMap(type: TaxonomyType, keys: Iterable<string> = []): Promise<Map<string, string>> {
  const cacheKey = await versionedKey(CACHE_NS.taxonomies, `labels:${type}`);
  let labels = await cache.wrap(cacheKey, CACHE_TTL_SECONDS.TAXONOMIES, () => loadLabels(type));
  if ([...keys].some((k) => !(k in labels))) {
    labels = await loadLabels(type);
    await cache.set(cacheKey, labels, CACHE_TTL_SECONDS.TAXONOMIES);
  }
  return new Map(Object.entries(labels));
}

/** Authoritative (uncached) check that `key` is an ACTIVE entry of `type`; else 422 INVALID_TAXONOMY_VALUE. */
async function assertActive(type: TaxonomyType, key: string, field: string): Promise<void> {
  const entry = await taxonomyRepository.findByTypeKey(type, key);
  if (!entry || !entry.isActive) {
    throw AppError.unprocessable(
      `"${key}" is not an available ${type.toLowerCase()}.`,
      ERROR_CODES.INVALID_TAXONOMY_VALUE,
      [{ location: 'body', field, message: 'Choose one of the available options', code: 'invalid_taxonomy' }],
    );
  }
}

async function create(input: CreateTaxonomyInput, actor: Actor): Promise<TaxonomyDto> {
  let created: TaxonomyRecord;
  try {
    created = await taxonomyRepository.create({
      type: input.type,
      key: input.key,
      label: input.label,
      description: input.description ?? null,
      isActive: input.isActive,
      sortOrder: input.sortOrder,
      createdBy: new Types.ObjectId(actor.userId),
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw AppError.conflict('That key already exists for this type.', ERROR_CODES.TAXONOMY_KEY_TAKEN, [
        { location: 'body', field: 'key', message: 'Already in use', code: 'taken' },
      ]);
    }
    throw err;
  }
  const dto = toTaxonomyDto(created);
  await eventBus.emit('taxonomy.changed', { type: created.type, action: 'created', taxonomy: dto, actor });
  return dto;
}

async function update(id: string, input: UpdateTaxonomyInput, actor: Actor): Promise<TaxonomyDto> {
  const set: Partial<TaxonomyRecord> = {
    updatedBy: new Types.ObjectId(actor.userId),
    ...(input.label !== undefined && { label: input.label }),
    ...(input.description !== undefined && { description: input.description }),
    ...(input.isActive !== undefined && { isActive: input.isActive }),
    ...(input.sortOrder !== undefined && { sortOrder: input.sortOrder }),
  };
  const updated = await taxonomyRepository.update(id, set);
  if (!updated) throw notFound();
  const dto = toTaxonomyDto(updated);
  await eventBus.emit('taxonomy.changed', { type: updated.type, action: 'updated', taxonomy: dto, actor });
  return dto;
}

async function remove(id: string, actor: Actor): Promise<void> {
  const current = await taxonomyRepository.findById(id);
  if (!current) throw notFound();
  const inUse = await usageCounters[current.type]?.(current.key);
  if (inUse) {
    throw AppError.conflict(
      `"${current.label}" is used by ${inUse} record${inUse === 1 ? '' : 's'}. Deactivate it instead.`,
      ERROR_CODES.TAXONOMY_IN_USE,
    );
  }
  await taxonomyRepository.delete(id);
  await eventBus.emit('taxonomy.changed', {
    type: current.type,
    action: 'deleted',
    taxonomy: toTaxonomyDto(current),
    actor,
  });
}

export const taxonomyService = { list, labelMap, assertActive, create, update, remove };
