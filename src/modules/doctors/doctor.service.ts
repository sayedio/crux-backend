import { Types } from 'mongoose';
import { CACHE_TTL_SECONDS } from '@/config/constants';
import { cache, CACHE_NS, versionedKey } from '@/core/cache';
import { isDuplicateKeyError } from '@/core/db/mongo-errors';
import { formatCode, nextSequence } from '@/core/db/counter.model';
import { AppError } from '@/core/errors/app-error';
import { eventBus, type EventBus } from '@/core/events/event-bus';
import {
  ERROR_CODES,
  type CreateDoctorInput,
  type DoctorDto,
  type DoctorFacetsDto,
  type DoctorOptionDto,
  type DoctorOptionsQuery,
  type ListDoctorsQuery,
  type UpdateDoctorInput,
} from '@/shared';
import type { Actor } from '../auth/auth.types';
import { taxonomyService } from '../taxonomies/taxonomy.service';
import { userRepository } from '../users/user.repository';
import { deriveDoctorFields } from './doctor.derived';
import { toDoctorDto, toDoctorListItem, toDoctorOption } from './doctor.mapper';
import type { DoctorRecord } from './doctor.model';
import { doctorRepository } from './doctor.repository';

export interface DoctorServiceDeps {
  repo: typeof doctorRepository;
  taxonomies: Pick<typeof taxonomyService, 'assertActive' | 'labelMap'>;
  events: Pick<EventBus, 'emit'>;
  /** Doctor ids already linked to a patient (for the "add doctor" picker). Provided by the patients module. */
  linkedDoctorIds: (patientId: string) => Promise<Types.ObjectId[]>;
}

const notFound = () => AppError.notFound('Doctor not found.', ERROR_CODES.DOCTOR_NOT_FOUND);
const staleVersion = () =>
  AppError.conflict(
    'This doctor was changed by someone else. Reload to see the latest details.',
    ERROR_CODES.VERSION_CONFLICT,
  );
const emailTaken = () =>
  AppError.conflict('Another doctor already uses this email.', ERROR_CODES.DOCTOR_EMAIL_TAKEN, [
    { location: 'body', field: 'email', message: 'Already in use', code: 'taken' },
  ]);

export function createDoctorService(deps: DoctorServiceDeps) {
  const { repo, taxonomies, events } = deps;

  async function toDto(record: DoctorRecord): Promise<DoctorDto> {
    const [labels, refs] = await Promise.all([
      taxonomies.labelMap('SPECIALIZATION', [record.specialization]),
      userRepository.findRefs([record.createdBy, record.updatedBy]),
    ]);
    return toDoctorDto(record, labels, {
      createdBy: record.createdBy ? (refs.get(String(record.createdBy)) ?? null) : null,
      updatedBy: record.updatedBy ? (refs.get(String(record.updatedBy)) ?? null) : null,
    });
  }

  async function list(query: ListDoctorsQuery) {
    const { items, pagination } = await repo.list(query);
    const labels = await taxonomies.labelMap(
      'SPECIALIZATION',
      items.map((d) => d.specialization),
    );
    return { items: items.map((d) => toDoctorListItem(d, labels)), pagination };
  }

  async function getById(id: string): Promise<DoctorDto> {
    const record = await repo.findById(id);
    if (!record) throw notFound();
    return toDto(record);
  }

  async function create(input: CreateDoctorInput, actor: Actor): Promise<DoctorDto> {
    await taxonomies.assertActive('SPECIALIZATION', input.specialization, 'specialization');
    const code = formatCode('DR', await nextSequence('doctor'));
    const actorId = new Types.ObjectId(actor.userId);
    let created: DoctorRecord;
    try {
      created = await repo.create({
        code,
        name: input.name,
        specialization: input.specialization,
        hospital: input.hospital,
        phone: input.phone,
        email: input.email,
        status: input.status,
        ...deriveDoctorFields({
          code,
          name: input.name,
          hospital: input.hospital,
          email: input.email,
          phone: input.phone,
        }),
        createdBy: actorId,
        updatedBy: actorId,
      });
    } catch (err) {
      if (isDuplicateKeyError(err, 'email')) throw emailTaken();
      throw err;
    }
    const dto = await toDto(created);
    await events.emit('doctor.created', { doctor: dto, actor });
    return dto;
  }

  async function update(id: string, input: UpdateDoctorInput, actor: Actor): Promise<DoctorDto> {
    const current = await repo.findById(id);
    if (!current) throw notFound();
    if (input.version !== current.version) throw staleVersion();
    if (input.specialization && input.specialization !== current.specialization) {
      await taxonomies.assertActive('SPECIALIZATION', input.specialization, 'specialization');
    }

    const { version, ...changes } = input;
    const merged = {
      name: changes.name ?? current.name,
      hospital: changes.hospital ?? current.hospital,
      email: changes.email ?? current.email,
      phone: changes.phone ?? current.phone,
    };
    const set = {
      ...changes,
      ...deriveDoctorFields({
        code: current.code,
        name: merged.name,
        hospital: merged.hospital,
        email: merged.email,
        phone: merged.phone,
      }),
      updatedBy: new Types.ObjectId(actor.userId),
    };

    let updated: DoctorRecord | null;
    try {
      updated = await repo.updateVersioned(id, version, set);
    } catch (err) {
      if (isDuplicateKeyError(err, 'email')) throw emailTaken();
      throw err;
    }
    if (!updated) throw staleVersion();

    const [before, after] = await Promise.all([toDto(current), toDto(updated)]);
    await events.emit('doctor.updated', { before, after, actor });
    return after;
  }

  async function remove(id: string, version: number, actor: Actor): Promise<void> {
    const current = await repo.findById(id);
    if (!current) throw notFound();
    if (current.activePatientCount > 0) {
      throw AppError.conflict(
        `Remove or reassign this doctor's ${current.activePatientCount} patient${current.activePatientCount === 1 ? '' : 's'} first.`,
        ERROR_CODES.DOCTOR_HAS_ACTIVE_PATIENTS,
      );
    }
    if (current.version !== version) throw staleVersion();

    const deleted = await repo.softDeleteVersioned(id, version, new Types.ObjectId(actor.userId));
    if (!deleted) {
      // Lost a race: either a patient was just assigned, or someone edited the doctor.
      const latest = await repo.findById(id);
      if (!latest) throw notFound();
      if (latest.activePatientCount > 0) {
        throw AppError.conflict(
          `Remove or reassign this doctor's ${latest.activePatientCount} patients first.`,
          ERROR_CODES.DOCTOR_HAS_ACTIVE_PATIENTS,
        );
      }
      throw staleVersion();
    }
    await events.emit('doctor.deleted', { doctor: await toDto(current), actor });
  }

  /** Counts per specialization / hospital / status over live doctors (cached 5 min). */
  async function facets(): Promise<DoctorFacetsDto> {
    const key = await versionedKey(CACHE_NS.doctorFacets, 'facets');
    return cache.wrap(key, CACHE_TTL_SECONDS.FACETS, async () => {
      const [specs, hospitals, statuses] = await Promise.all([
        repo.facetSpecializations(),
        repo.facetHospitals(),
        repo.facetStatuses(),
      ]);
      const labels = await taxonomies.labelMap(
        'SPECIALIZATION',
        specs.map((s) => s._id),
      );

      // label = the most frequent display spelling of each hospital key
      const byKey = new Map<string, { count: number; label: string; labelCount: number }>();
      for (const h of hospitals) {
        const entry = byKey.get(h._id.key);
        if (!entry) byKey.set(h._id.key, { count: h.count, label: h._id.label, labelCount: h.count });
        else {
          entry.count += h.count;
          // most frequent spelling wins; ties resolve alphabetically so the label is stable across runs
          if (h.count > entry.labelCount || (h.count === entry.labelCount && h._id.label < entry.label)) {
            entry.label = h._id.label;
            entry.labelCount = h.count;
          }
        }
      }

      return {
        specializations: specs
          .map((s) => ({ key: s._id, label: labels.get(s._id) ?? s._id, count: s.count }))
          .sort((a, b) => a.label.localeCompare(b.label)),
        hospitals: [...byKey]
          .map(([k, v]) => ({ key: k, label: v.label, count: v.count }))
          .sort((a, b) => a.label.localeCompare(b.label)),
        statuses: statuses.map((s) => ({ key: s._id, count: s.count })),
      };
    });
  }

  async function options(query: DoctorOptionsQuery): Promise<DoctorOptionDto[]> {
    const exclude = query.excludePatientId ? await deps.linkedDoctorIds(query.excludePatientId) : [];
    const items = await repo.options(query, exclude);
    const labels = await taxonomies.labelMap(
      'SPECIALIZATION',
      items.map((d) => d.specialization),
    );
    return items.map((d) => toDoctorOption(d, labels));
  }

  return { list, getById, create, update, remove, facets, options };
}

export type DoctorService = ReturnType<typeof createDoctorService>;

/**
 * Default instance. `linkedDoctorIds` is wired by the patients module at startup
 * (see modules/wiring.ts) to keep the doctors module free of a patients import.
 */
let linkedDoctorIdsProvider: DoctorServiceDeps['linkedDoctorIds'] = async () => [];
export const setLinkedDoctorIdsProvider = (fn: DoctorServiceDeps['linkedDoctorIds']): void => {
  linkedDoctorIdsProvider = fn;
};

export const doctorService = createDoctorService({
  repo: doctorRepository,
  taxonomies: taxonomyService,
  events: eventBus,
  linkedDoctorIds: (patientId) => linkedDoctorIdsProvider(patientId),
});
