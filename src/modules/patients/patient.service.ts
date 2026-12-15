import { Types } from 'mongoose';
import { formatCode, nextSequence } from '@/core/db/counter.model';
import { withTransaction } from '@/core/db/transaction';
import { AppError } from '@/core/errors/app-error';
import { eventBus } from '@/core/events/event-bus';
import {
  ERROR_CODES,
  type Address,
  type CreatePatientUnderDoctorInput,
  type DoctorSummary,
  type ErrorDetail,
  type ListDoctorPatientsQuery,
  type ListPatientsQuery,
  type PatientDto,
  type PatientListItemDto,
  type PatientOptionDto,
  type PatientOptionsQuery,
  type UpdatePatientInput,
} from '@/shared';
import { toAssignmentDtos } from '../assignments/assignment.mapper';
import { assignInSession, endAllForPatientInSession } from '../assignments/assignment.service';
import type { AssignmentRecord } from '../assignments/assignment.model';
import type { Actor } from '../auth/auth.types';
import { doctorRepository } from '../doctors/doctor.repository';
import { loadDoctorSummaries } from '../doctors/doctor.summaries';
import { taxonomyService } from '../taxonomies/taxonomy.service';
import { userRepository } from '../users/user.repository';
import { dateOnlyToDate, dateToDateOnly, derivePatientFields, todayDateOnly } from './patient.derived';
import { toPatientDto, toPatientListItem, toPatientOption } from './patient.mapper';
import type { PatientRecord } from './patient.model';
import { patientRepository, type PatientListRecord } from './patient.repository';

const notFound = () => AppError.notFound('Patient not found.', ERROR_CODES.PATIENT_NOT_FOUND);
const staleVersion = () =>
  AppError.conflict(
    'This patient was changed by someone else. Reload to see the latest details.',
    ERROR_CODES.VERSION_CONFLICT,
  );
const bodyIssue = (field: string, message: string): ErrorDetail[] => [
  { location: 'body', field, message, code: 'invalid' },
];

const oid = (id: string) => new Types.ObjectId(id);

async function toDto(record: PatientRecord): Promise<PatientDto> {
  const [doctors, labels, refs] = await Promise.all([
    loadDoctorSummaries(record.doctorIds),
    taxonomyService.labelMap('CONDITION', [record.condition]),
    userRepository.findRefs([record.createdBy, record.updatedBy]),
  ]);
  return toPatientDto(record, labels, doctors, {
    createdBy: record.createdBy ? (refs.get(String(record.createdBy)) ?? null) : null,
    updatedBy: record.updatedBy ? (refs.get(String(record.updatedBy)) ?? null) : null,
  });
}

/** List items with their doctors resolved by ONE extra query (no N+1). */
async function toListItems(records: PatientListRecord[]): Promise<PatientListItemDto[]> {
  const [doctors, labels] = await Promise.all([
    loadDoctorSummaries(records.flatMap((p) => p.doctorIds)),
    taxonomyService.labelMap(
      'CONDITION',
      records.map((p) => p.condition),
    ),
  ]);
  const byId: ReadonlyMap<string, DoctorSummary> = doctors;
  return records.map((p) => toPatientListItem(p, labels, byId));
}

async function list(query: ListPatientsQuery) {
  const { items, pagination } = await patientRepository.list(query);
  return { items: await toListItems(items), pagination };
}

async function listForDoctor(doctorId: string, query: ListDoctorPatientsQuery) {
  const doctor = await doctorRepository.findById(doctorId);
  if (!doctor) throw AppError.notFound('Doctor not found.', ERROR_CODES.DOCTOR_NOT_FOUND);
  const { items, pagination } = await patientRepository.listForDoctor(doctorId, query);
  return { items: await toListItems(items), pagination };
}

async function getById(id: string): Promise<PatientDto> {
  const record = await patientRepository.findById(id);
  if (!record) throw notFound();
  return toDto(record);
}

async function options(query: PatientOptionsQuery): Promise<PatientOptionDto[]> {
  const items = await patientRepository.options(query);
  const labels = await taxonomyService.labelMap(
    'CONDITION',
    items.map((p) => p.condition),
  );
  return items.map((p) => toPatientOption(p, labels));
}

/** Shared by `POST /patients` and `POST /doctors/:id/patients`: patient + links commit together or not at all. */
async function createWithDoctors(
  input: CreatePatientUnderDoctorInput,
  doctorIds: string[],
  actor: Actor,
  viaDoctorId?: string,
): Promise<PatientDto> {
  await taxonomyService.assertActive('CONDITION', input.condition, 'condition');
  const uniqueDoctorIds = [...new Set(doctorIds)];
  const code = formatCode('PT', await nextSequence('patient'));
  const actorId = oid(actor.userId);
  const careStatus = input.careStatus;

  const { fresh: record, links } = await withTransaction(async (session) => {
    const patientId = await patientRepository.create(
      {
        code,
        name: input.name,
        dateOfBirth: dateOnlyToDate(input.dateOfBirth),
        gender: input.gender,
        phone: input.phone,
        email: input.email ?? null,
        bloodGroup: input.bloodGroup ?? null,
        address: (input.address ?? null) as Address | null,
        condition: input.condition,
        severity: input.severity,
        careStatus,
        intakeDate: dateOnlyToDate(input.intakeDate ?? todayDateOnly()),
        dischargedAt: input.dischargedAt ? dateOnlyToDate(input.dischargedAt) : null,
        notes: input.notes ?? null,
        ...derivePatientFields({ code, name: input.name, email: input.email, phone: input.phone }),
        createdBy: actorId,
        updatedBy: actorId,
      },
      session,
    );
    const links: AssignmentRecord[] = [];
    for (const doctorId of uniqueDoctorIds) {
      links.push((await assignInSession(oid(doctorId), patientId, actorId, session)).assignment);
    }
    const fresh = await patientRepository.findByIdInSession(patientId, session);
    if (!fresh) throw notFound();
    return { fresh, links };
  });

  const dto = await toDto(record);
  await eventBus.emit('patient.created', { patient: dto, actor, ...(viaDoctorId && { viaDoctorId }) });
  // each new link is also an assignment event (audit + cache)
  for (const assignment of await toAssignmentDtos(links)) {
    await eventBus.emit('assignment.created', { assignment, actor });
  }
  return dto;
}

async function update(id: string, input: UpdatePatientInput, actor: Actor): Promise<PatientDto> {
  const current = await patientRepository.findById(id);
  if (!current) throw notFound();
  if (input.version !== current.version) throw staleVersion();

  const { version, ...changes } = input;
  if (changes.condition && changes.condition !== current.condition) {
    await taxonomyService.assertActive('CONDITION', changes.condition, 'condition');
  }

  // Re-check the cross-field discharge rules on the merged document.
  const careStatus = changes.careStatus ?? current.careStatus;
  const intake = changes.intakeDate ?? dateToDateOnly(current.intakeDate);
  const currentDischarge = current.dischargedAt ? dateToDateOnly(current.dischargedAt) : null;
  let discharge = changes.dischargedAt !== undefined ? changes.dischargedAt : currentDischarge;
  if (careStatus !== 'DISCHARGED') {
    if (changes.dischargedAt) {
      throw AppError.unprocessable(
        'Discharge date is only allowed when the patient is discharged.',
        ERROR_CODES.VALIDATION_FAILED,
        bodyIssue('dischargedAt', 'Discharge date is only allowed when the patient is discharged'),
      );
    }
    discharge = null; // leaving DISCHARGED clears the date
  } else if (!discharge) {
    throw AppError.unprocessable(
      'Discharge date is required when the patient is discharged.',
      ERROR_CODES.VALIDATION_FAILED,
      bodyIssue('dischargedAt', 'Discharge date is required when the patient is discharged'),
    );
  }
  if (discharge && discharge < intake) {
    throw AppError.unprocessable(
      'Discharge date cannot be before the intake date.',
      ERROR_CODES.VALIDATION_FAILED,
      bodyIssue('dischargedAt', 'Discharge date cannot be before the intake date'),
    );
  }

  const set: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changes)) if (value !== undefined) set[key] = value;
  if (changes.dateOfBirth) set['dateOfBirth'] = dateOnlyToDate(changes.dateOfBirth);
  if (changes.intakeDate) set['intakeDate'] = dateOnlyToDate(changes.intakeDate);
  set['dischargedAt'] = discharge ? dateOnlyToDate(discharge) : null;
  Object.assign(
    set,
    derivePatientFields({
      code: current.code,
      name: changes.name ?? current.name,
      email: changes.email !== undefined ? changes.email : current.email,
      phone: changes.phone ?? current.phone,
    }),
    { updatedBy: oid(actor.userId) },
  );

  const updated = await patientRepository.updateVersioned(id, version, set);
  if (!updated) throw staleVersion();

  const [before, after] = await Promise.all([toDto(current), toDto(updated)]);
  await eventBus.emit('patient.updated', { before, after, actor });
  return after;
}

/** Soft delete: ends every active link and fixes the doctors' counters in the same transaction. */
async function remove(id: string, version: number, actor: Actor): Promise<void> {
  const current = await patientRepository.findById(id);
  if (!current) throw notFound();
  if (current.version !== version) throw staleVersion();
  const actorId = oid(actor.userId);

  const ended = await withTransaction(async (session) => {
    const deleted = await patientRepository.softDeleteVersioned(id, version, actorId, session);
    if (!deleted) throw staleVersion();
    return endAllForPatientInSession(current._id, actorId, session);
  });

  const dto = await toDto(current);
  const assignmentDtos = await toAssignmentDtos(ended);
  await eventBus.emit('patient.deleted', { patient: dto, actor, endedAssignments: ended.length });
  for (const assignment of assignmentDtos) await eventBus.emit('assignment.ended', { assignment, actor });
}

export const patientService = {
  list,
  listForDoctor,
  getById,
  options,
  update,
  remove,
  create: (input: CreatePatientUnderDoctorInput & { doctorIds: string[] }, actor: Actor) => {
    const { doctorIds, ...rest } = input;
    return createWithDoctors(rest, doctorIds, actor);
  },
  createUnderDoctor: (doctorId: string, input: CreatePatientUnderDoctorInput, actor: Actor) =>
    createWithDoctors(input, [doctorId], actor, doctorId),
};
