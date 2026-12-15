import { Types } from 'mongoose';
import { eventBus } from '@/core/events/event-bus';
import type { DomainEvents } from '@/core/events/domain-events';
import type { Actor } from '../auth/auth.types';
import type { AuditChange, AuditEntityType } from './audit.model';
import { auditRepository, type NewAuditLog } from './audit.repository';

const oid = (id: string | null | undefined): Types.ObjectId | null =>
  id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

type Entry = Omit<NewAuditLog, 'actorId' | 'actorRole' | 'ip' | 'userAgent' | 'requestId' | 'changes'> & {
  changes?: AuditChange[];
};
interface Origin {
  actorId: string | null;
  actorRole: Actor['role'] | null;
  ip: string;
  userAgent: string;
  requestId: string;
}

const fromActor = (a: Actor): Origin => ({
  actorId: a.userId,
  actorRole: a.role,
  ip: a.ip,
  userAgent: a.userAgent,
  requestId: a.requestId,
});

async function write(origin: Origin, entry: Entry): Promise<void> {
  await auditRepository.insert({
    ...entry,
    changes: entry.changes ?? [],
    actorId: oid(origin.actorId),
    actorRole: origin.actorRole,
    ip: origin.ip || null,
    userAgent: origin.userAgent || null,
    requestId: origin.requestId || null,
  });
}

/** `{ key, label }` taxonomy refs compare/record by key; everything else as-is. */
const plain = (v: unknown): unknown =>
  typeof v === 'object' && v !== null && 'key' in v && 'label' in v ? (v as { key: unknown }).key : v;

/**
 * Field-level diff of two DTOs, restricted to `fields`. Fields in `redact` record THAT they changed but never
 * their content (patient notes). Credentials never appear in DTOs, so they cannot leak here.
 */
export function diffFields(
  before: object | null,
  after: object,
  fields: readonly string[],
  redact: readonly string[] = [],
): AuditChange[] {
  const changes: AuditChange[] = [];
  const b = (before ?? {}) as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  for (const field of fields) {
    const from = plain(b[field] ?? null);
    const to = plain(a[field] ?? null);
    if (JSON.stringify(from) === JSON.stringify(to)) continue;
    changes.push(
      redact.includes(field) ? { field, from: '[redacted]', to: '[redacted]' } : { field, from, to },
    );
  }
  return changes;
}

const DOCTOR_FIELDS = ['name', 'specialization', 'hospital', 'phone', 'email', 'status'] as const;
const PATIENT_FIELDS = [
  'name',
  'dateOfBirth',
  'gender',
  'phone',
  'email',
  'bloodGroup',
  'address',
  'condition',
  'severity',
  'careStatus',
  'intakeDate',
  'dischargedAt',
  'notes',
] as const;
const USER_FIELDS = ['name', 'email', 'role', 'status'] as const;

const names = (changes: AuditChange[]): string => changes.map((c) => c.field).join(', ');
const label = (name: string, code?: string | null): string => (code ? `${name} (${code})` : name);

let registered = false;

/** Subscribes the audit trail to every domain event. Writes happen after the main operation committed. */
export function registerAuditListeners(): void {
  if (registered) return;
  registered = true;
  const on = eventBus.on.bind(eventBus);

  // ---- auth ----
  on('auth.login', (e) =>
    write(
      { actorId: e.userId, actorRole: null, ip: e.ip, userAgent: e.userAgent, requestId: e.requestId },
      {
        action: 'auth.login',
        entityType: 'USER',
        entityId: oid(e.userId),
        entityCode: null,
        summary: 'Signed in',
      },
    ),
  );
  on('auth.logout', (e) =>
    write(
      { actorId: e.userId, actorRole: null, ip: e.ip, userAgent: e.userAgent, requestId: e.requestId },
      {
        action: 'auth.logout',
        entityType: 'USER',
        entityId: oid(e.userId),
        entityCode: null,
        summary: 'Signed out',
      },
    ),
  );
  on('auth.login_failed', (e) =>
    write(
      { actorId: e.userId, actorRole: null, ip: e.ip, userAgent: e.userAgent, requestId: e.requestId },
      {
        action: 'auth.login_failed',
        entityType: 'USER',
        entityId: oid(e.userId),
        entityCode: null,
        summary: clip(`Failed sign-in for ${clip(e.email, 120)} (${e.reason.replace(/_/g, ' ')})`, 500),
      },
    ),
  );
  on('auth.token_reuse_detected', (e) =>
    write(
      { actorId: e.userId, actorRole: null, ip: e.ip, userAgent: e.userAgent, requestId: e.requestId },
      {
        action: 'auth.token_reuse_detected',
        entityType: 'SESSION',
        entityId: oid(e.familyId),
        entityCode: null,
        summary: 'Refresh token reuse detected; all sessions of this sign-in were revoked',
      },
    ),
  );

  // ---- users ----
  on('user.created', (e) =>
    write(fromActor(e.actor), {
      action: 'user.created',
      entityType: 'USER',
      entityId: oid(e.user.id),
      entityCode: null,
      summary: `Created user ${e.user.name} (${e.user.role})`,
    }),
  );
  on('user.updated', (e) => {
    const changes = diffFields(e.before, e.after, USER_FIELDS);
    const summary =
      e.reason === 'password_reset'
        ? `Reset the password of ${e.after.name}`
        : e.reason === 'password_changed'
          ? 'Changed own password'
          : `Updated user ${e.after.name}${changes.length ? `: ${names(changes)}` : ''}`;
    return write(fromActor(e.actor), {
      action: 'user.updated',
      entityType: 'USER',
      entityId: oid(e.userId),
      entityCode: null,
      summary,
      changes,
    });
  });

  // ---- taxonomies ----
  on('taxonomy.changed', (e) =>
    write(fromActor(e.actor), {
      action: `taxonomy.${e.action}`,
      entityType: 'TAXONOMY',
      entityId: oid(e.taxonomy.id),
      entityCode: e.taxonomy.key,
      summary: `${e.action[0]?.toUpperCase()}${e.action.slice(1)} ${e.type.toLowerCase()} "${e.taxonomy.label}"`,
    }),
  );

  // ---- doctors ----
  const doctorEntry = (
    action: string,
    d: { id: string; code: string },
    summary: string,
    changes?: AuditChange[],
  ) => ({
    action,
    entityType: 'DOCTOR' as AuditEntityType,
    entityId: oid(d.id),
    entityCode: d.code,
    summary,
    ...(changes && { changes }),
  });
  on('doctor.created', (e) =>
    write(
      fromActor(e.actor),
      doctorEntry('doctor.created', e.doctor, `Added Dr. ${label(e.doctor.name, e.doctor.code)}`),
    ),
  );
  on('doctor.updated', (e) => {
    const changes = diffFields(e.before, e.after, DOCTOR_FIELDS);
    return write(
      fromActor(e.actor),
      doctorEntry(
        'doctor.updated',
        e.after,
        `Updated Dr. ${label(e.after.name, e.after.code)}${changes.length ? `: ${names(changes)}` : ''}`,
        changes,
      ),
    );
  });
  on('doctor.deleted', (e) =>
    write(
      fromActor(e.actor),
      doctorEntry('doctor.deleted', e.doctor, `Deleted Dr. ${label(e.doctor.name, e.doctor.code)}`),
    ),
  );

  // ---- patients ----
  const patientEntry = (
    action: string,
    p: { id: string; code: string },
    summary: string,
    changes?: AuditChange[],
  ) => ({
    action,
    entityType: 'PATIENT' as AuditEntityType,
    entityId: oid(p.id),
    entityCode: p.code,
    summary,
    ...(changes && { changes }),
  });
  on('patient.created', (e) => {
    const doctors = e.patient.doctors.map((d) => `Dr. ${d.name}`);
    const suffix = doctors.length ? `, assigned to ${doctors.join(', ')}` : '';
    return write(
      fromActor(e.actor),
      patientEntry(
        'patient.created',
        e.patient,
        `Registered ${label(e.patient.name, e.patient.code)}${suffix}`,
      ),
    );
  });
  on('patient.updated', (e) => {
    const changes = diffFields(e.before, e.after, PATIENT_FIELDS, ['notes']);
    return write(
      fromActor(e.actor),
      patientEntry(
        'patient.updated',
        e.after,
        `Updated ${label(e.after.name, e.after.code)}${changes.length ? `: ${names(changes)}` : ''}`,
        changes,
      ),
    );
  });
  on('patient.deleted', (e) =>
    write(
      fromActor(e.actor),
      patientEntry(
        'patient.deleted',
        e.patient,
        `Deleted ${label(e.patient.name, e.patient.code)}${e.endedAssignments ? ` and ended ${e.endedAssignments} assignment${e.endedAssignments === 1 ? '' : 's'}` : ''}`,
      ),
    ),
  );

  // ---- assignments ----
  on('assignment.created', (e) =>
    write(fromActor(e.actor), {
      action: 'assignment.created',
      entityType: 'ASSIGNMENT',
      entityId: oid(e.assignment.id),
      entityCode: e.assignment.patient.code,
      summary: `Added ${label(e.assignment.patient.name, e.assignment.patient.code)} to Dr. ${e.assignment.doctor.name}`,
    }),
  );
  on('assignment.ended', (e) =>
    write(fromActor(e.actor), {
      action: 'assignment.ended',
      entityType: 'ASSIGNMENT',
      entityId: oid(e.assignment.id),
      entityCode: e.assignment.patient.code,
      summary:
        e.assignment.endReason === 'PATIENT_DELETED'
          ? `Ended ${label(e.assignment.patient.name, e.assignment.patient.code)} with Dr. ${e.assignment.doctor.name} (patient deleted)`
          : `Removed ${label(e.assignment.patient.name, e.assignment.patient.code)} from Dr. ${e.assignment.doctor.name}`,
    }),
  );
}

/** Test helper: lets a fresh module graph re-register. */
export function resetAuditListenersForTests(): void {
  registered = false;
}

export type { DomainEvents };
