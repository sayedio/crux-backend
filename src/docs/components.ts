import {
  ASSIGNMENT_STATUSES,
  BLOOD_GROUPS,
  CARE_STATUSES,
  DOCTOR_STATUSES,
  END_REASONS,
  GENDERS,
  ROLES,
  SEVERITIES,
  TAXONOMY_TYPES,
  USER_STATUSES,
  ERROR_CODES,
} from '@/shared';

/** Hand-written JSON Schemas for the response DTOs (mirrors `src/shared/dto.ts`). */
export type Json = Record<string, unknown>;

export const t = {
  str: (extra: Json = {}): Json => ({ type: 'string', ...extra }),
  int: (extra: Json = {}): Json => ({ type: 'integer', ...extra }),
  num: (extra: Json = {}): Json => ({ type: 'number', ...extra }),
  bool: (): Json => ({ type: 'boolean' }),
  date: (): Json => ({ type: 'string', format: 'date' }),
  dateTime: (): Json => ({ type: 'string', format: 'date-time' }),
  nullable: (s: Json): Json => ({ anyOf: [s, { type: 'null' }] }),
  arr: (items: Json): Json => ({ type: 'array', items }),
  enum: (values: readonly string[]): Json => ({ type: 'string', enum: [...values] }),
  ref: (name: string): Json => ({ $ref: `#/components/schemas/${name}` }),
  obj: (properties: Record<string, Json>, required: string[] = Object.keys(properties)): Json => ({
    type: 'object',
    properties,
    required,
  }),
};

const { str, int, num, bool, date, dateTime, nullable, arr, enum: en, ref, obj } = t;
const id = str({ pattern: '^[a-f0-9]{24}$', description: 'MongoDB ObjectId' });

export const COMPONENT_SCHEMAS: Record<string, Json> = {
  ErrorDetail: obj({ field: str(), location: en(['body', 'query', 'params']), message: str(), code: str() }, [
    'message',
  ]),
  ApiError: obj({
    success: { const: false },
    statusCode: int(),
    message: str(),
    error: obj({ code: en(Object.values(ERROR_CODES)), details: arr(ref('ErrorDetail')) }, ['code']),
    requestId: str(),
  }),
  PaginationMeta: obj({
    page: int(),
    perPage: int(),
    total: int(),
    totalPages: int(),
    hasNextPage: bool(),
    hasPrevPage: bool(),
  }),
  CursorMeta: obj({ limit: int(), hasNextPage: bool(), nextCursor: nullable(str()) }),
  UserRef: obj({ id, name: str() }),
  TaxonomyRef: obj({ key: str(), label: str() }),
  Address: obj({ line1: str(), city: str(), state: str(), postalCode: str(), country: str() }, []),

  UserDto: obj({
    id,
    name: str(),
    email: str({ format: 'email' }),
    role: en(ROLES),
    status: en(USER_STATUSES),
    lastLoginAt: nullable(dateTime()),
    createdAt: dateTime(),
  }),
  AuthSessionDto: obj({ user: ref('UserDto'), permissions: arr(str()) }),
  CsrfDto: obj({ csrfToken: str() }),
  TaxonomyDto: obj({
    id,
    type: en(TAXONOMY_TYPES),
    key: str(),
    label: str(),
    description: nullable(str()),
    isActive: bool(),
    sortOrder: int(),
  }),

  DoctorSummary: obj({
    id,
    code: str({ example: 'DR-000001' }),
    name: str(),
    specialization: ref('TaxonomyRef'),
  }),
  DoctorListItemDto: {
    allOf: [
      ref('DoctorSummary'),
      obj({
        hospital: str(),
        phone: str({ example: '+8801712345678' }),
        email: str({ format: 'email' }),
        status: en(DOCTOR_STATUSES),
        activePatientCount: int(),
        createdAt: dateTime(),
      }),
    ],
  },
  DoctorDto: {
    allOf: [
      ref('DoctorListItemDto'),
      obj({
        version: int({ description: 'Send back on update/delete (optimistic concurrency).' }),
        updatedAt: dateTime(),
        createdBy: nullable(ref('UserRef')),
        updatedBy: nullable(ref('UserRef')),
      }),
    ],
  },
  DoctorOptionDto: {
    allOf: [ref('DoctorSummary'), obj({ hospital: str(), activePatientCount: int() })],
  },
  DoctorFacetsDto: obj({
    specializations: arr(obj({ key: str(), label: str(), count: int() })),
    hospitals: arr(obj({ key: str(), label: str(), count: int() })),
    statuses: arr(obj({ key: en(DOCTOR_STATUSES), count: int() })),
  }),

  PatientSummary: obj({ id, code: str({ example: 'PT-000001' }), name: str() }),
  PatientListItemDto: {
    allOf: [
      ref('PatientSummary'),
      obj({
        age: int(),
        gender: en(GENDERS),
        phone: str(),
        condition: ref('TaxonomyRef'),
        severity: en(SEVERITIES),
        careStatus: en(CARE_STATUSES),
        intakeDate: date(),
        doctors: arr(ref('DoctorSummary')),
        activeDoctorCount: int(),
      }),
    ],
  },
  PatientDto: {
    allOf: [
      ref('PatientListItemDto'),
      obj({
        dateOfBirth: date(),
        email: nullable(str({ format: 'email' })),
        bloodGroup: nullable(en(BLOOD_GROUPS)),
        address: nullable(ref('Address')),
        dischargedAt: nullable(date()),
        notes: nullable(str()),
        version: int(),
        createdAt: dateTime(),
        updatedAt: dateTime(),
        createdBy: nullable(ref('UserRef')),
        updatedBy: nullable(ref('UserRef')),
      }),
    ],
  },
  PatientOptionDto: {
    allOf: [
      ref('PatientSummary'),
      obj({ age: int(), condition: ref('TaxonomyRef'), activeDoctorCount: int() }),
    ],
  },

  AssignmentDto: obj({
    id,
    doctor: ref('DoctorSummary'),
    patient: ref('PatientSummary'),
    status: en(ASSIGNMENT_STATUSES),
    assignedAt: dateTime(),
    assignedBy: nullable(ref('UserRef')),
    endedAt: nullable(dateTime()),
    endedBy: nullable(ref('UserRef')),
    endReason: nullable(en(END_REASONS)),
  }),

  SummaryDto: obj({
    range: obj({ from: dateTime(), to: dateTime() }),
    doctors: obj({ total: int(), active: int(), onLeave: int(), newInRange: int(), newPrevRange: int() }),
    patients: obj({
      total: int(),
      critical: int(),
      unassigned: int(),
      admitted: int(),
      newInRange: int(),
      newPrevRange: int(),
    }),
    assignments: obj({ active: int(), avgPatientsPerDoctor: num() }),
  }),
  TrendDto: obj({
    metric: en(['patients', 'doctors']),
    interval: en(['day', 'week', 'month']),
    timezone: str(),
    points: arr(obj({ bucket: str({ description: 'YYYY-MM-DD of the bucket start' }), count: int() })),
    total: int(),
  }),
  PatientsPerDoctorDto: obj({
    top: arr(obj({ doctor: ref('DoctorSummary'), activePatientCount: int() })),
    distribution: arr(obj({ bucket: en(['0', '1–5', '6–10', '11–20', '21–50', '51+']), count: int() })),
  }),
  DistributionDto: obj({
    dimension: str(),
    total: int(),
    items: arr(obj({ key: str(), label: str(), count: int(), share: num({ minimum: 0, maximum: 1 }) })),
  }),

  AuditLogDto: obj({
    id,
    action: str({ example: 'patient.created' }),
    entityType: en(['USER', 'DOCTOR', 'PATIENT', 'ASSIGNMENT', 'TAXONOMY', 'SESSION']),
    entityId: nullable(id),
    entityCode: nullable(str()),
    summary: str(),
    actor: nullable(ref('UserRef')),
    createdAt: dateTime(),
  }),
};
