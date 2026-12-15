import { z, type ZodType } from 'zod';
import {
  changePasswordSchema,
  createDoctorSchema,
  createPatientSchema,
  createPatientUnderDoctorSchema,
  createTaxonomySchema,
  createUserSchema,
  distributionQuerySchema,
  doctorIdParams,
  doctorOptionsQuerySchema,
  doctorPatientParams,
  listAuditLogsQuerySchema,
  listDoctorPatientsQuerySchema,
  listDoctorsQuerySchema,
  listPatientsQuerySchema,
  listTaxonomiesQuerySchema,
  listUsersQuerySchema,
  loginSchema,
  patientIdParams,
  patientOptionsQuerySchema,
  patientsPerDoctorQuerySchema,
  resetUserPasswordSchema,
  summaryQuerySchema,
  taxonomyIdParams,
  trendsQuerySchema,
  updateDoctorSchema,
  updatePatientSchema,
  updateTaxonomySchema,
  updateUserSchema,
  userIdParams,
  versionQuery,
} from '@/shared';
import { COMPONENT_SCHEMAS, t, type Json } from './components';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Access = 'public' | 'auth' | string; // string = permission, e.g. "doctor:read"

interface Operation {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  description?: string;
  access: Access;
  /** Roles that hold the permission (documentation only). */
  roles?: string;
  params?: ZodType;
  query?: ZodType;
  body?: ZodType;
  /** Response `data` schema; omitted for message-only responses. */
  data?: Json;
  /** 'page' → adds `meta.pagination`; 'cursor' → `meta.cursor`. */
  meta?: 'page' | 'cursor';
  status?: number;
  /** Extra documented statuses → explanation (error codes). */
  errors?: Record<number, string>;
}

const ref = t.ref;
const list = (name: string): Json => t.arr(ref(name));
const SA_A_V = 'SUPER_ADMIN, ADMIN, VIEWER';
const SA_A = 'SUPER_ADMIN, ADMIN';
const MULTI = 'Multi-value filters accept comma-separated values (e.g. `severity=HIGH,CRITICAL`).';

const OPERATIONS: Operation[] = [
  // ---- Health ----
  {
    method: 'get',
    path: '/health/live',
    tag: 'Health',
    summary: 'Liveness probe',
    access: 'public',
    data: t.obj({ status: t.str(), uptime: t.int() }),
  },
  {
    method: 'get',
    path: '/health/ready',
    tag: 'Health',
    summary: 'Readiness probe (database reachable)',
    access: 'public',
    data: t.obj({ mongo: t.str(), redis: t.str() }),
    errors: { 503: 'SERVICE_UNAVAILABLE' },
  },

  // ---- Auth ----
  {
    method: 'get',
    path: '/auth/csrf',
    tag: 'Auth',
    summary: 'Issue a CSRF token',
    description:
      'Sets the `dt_csrf` cookie and returns the token. Echo it in the `X-CSRF-Token` header on every POST/PUT/PATCH/DELETE (double-submit cookie).',
    access: 'public',
    data: ref('CsrfDto'),
  },
  {
    method: 'post',
    path: '/auth/login',
    tag: 'Auth',
    summary: 'Sign in',
    description:
      'Sets the `dt_at` (access JWT), `dt_rt` (rotating refresh token, path `/api/v1/auth`) and `dt_csrf` cookies.',
    access: 'public',
    body: loginSchema,
    data: ref('AuthSessionDto'),
    errors: {
      401: 'AUTH_INVALID_CREDENTIALS, AUTH_USER_DISABLED',
      403: 'CSRF_INVALID',
      429: 'AUTH_ACCOUNT_LOCKED, RATE_LIMITED',
    },
  },
  {
    method: 'post',
    path: '/auth/refresh',
    tag: 'Auth',
    summary: 'Rotate the refresh token and issue a new access token',
    description: 'Uses the `dt_rt` cookie. Reuse of a rotated token revokes the whole session family.',
    access: 'public',
    data: ref('AuthSessionDto'),
    errors: { 401: 'AUTH_REFRESH_INVALID, AUTH_REFRESH_REUSED', 409: 'AUTH_REFRESH_RACE' },
  },
  { method: 'post', path: '/auth/logout', tag: 'Auth', summary: 'Sign out this session', access: 'public' },
  {
    method: 'post',
    path: '/auth/logout-all',
    tag: 'Auth',
    summary: 'Sign out everywhere',
    access: 'auth',
    roles: SA_A_V,
  },
  {
    method: 'get',
    path: '/auth/me',
    tag: 'Auth',
    summary: 'Current user and permissions',
    access: 'auth',
    roles: SA_A_V,
    data: ref('AuthSessionDto'),
  },
  {
    method: 'patch',
    path: '/auth/me/password',
    tag: 'Auth',
    summary: 'Change own password',
    description: 'Revokes every other session.',
    access: 'auth',
    roles: SA_A_V,
    body: changePasswordSchema,
    data: ref('AuthSessionDto'),
    errors: { 401: 'AUTH_INVALID_CREDENTIALS (current password wrong)' },
  },

  // ---- Users ----
  {
    method: 'get',
    path: '/users',
    tag: 'Users',
    summary: 'List portal users',
    access: 'user:read',
    roles: 'SUPER_ADMIN',
    query: listUsersQuerySchema,
    data: list('UserDto'),
    meta: 'page',
  },
  {
    method: 'post',
    path: '/users',
    tag: 'Users',
    summary: 'Create a portal user',
    access: 'user:manage',
    roles: 'SUPER_ADMIN',
    body: createUserSchema,
    data: ref('UserDto'),
    status: 201,
    errors: { 409: 'USER_EMAIL_TAKEN' },
  },
  {
    method: 'get',
    path: '/users/{userId}',
    tag: 'Users',
    summary: 'Get a portal user',
    access: 'user:read',
    roles: 'SUPER_ADMIN',
    params: userIdParams,
    data: ref('UserDto'),
    errors: { 404: 'USER_NOT_FOUND' },
  },
  {
    method: 'patch',
    path: '/users/{userId}',
    tag: 'Users',
    summary: 'Update name, role or status',
    access: 'user:manage',
    roles: 'SUPER_ADMIN',
    params: userIdParams,
    body: updateUserSchema,
    data: ref('UserDto'),
    errors: { 403: 'CANNOT_MODIFY_SELF', 404: 'USER_NOT_FOUND', 409: 'LAST_SUPER_ADMIN' },
  },
  {
    method: 'post',
    path: '/users/{userId}/password',
    tag: 'Users',
    summary: "Set a user's password",
    description: "Revokes all of the user's sessions.",
    access: 'user:manage',
    roles: 'SUPER_ADMIN',
    params: userIdParams,
    body: resetUserPasswordSchema,
    errors: { 404: 'USER_NOT_FOUND' },
  },

  // ---- Taxonomies ----
  {
    method: 'get',
    path: '/taxonomies',
    tag: 'Taxonomies',
    summary: 'List controlled vocabularies (specializations, conditions)',
    description: 'Not paginated; cached for 5 minutes. Sorted by `sortOrder`, then label.',
    access: 'taxonomy:read',
    roles: SA_A_V,
    query: listTaxonomiesQuerySchema,
    data: list('TaxonomyDto'),
  },
  {
    method: 'post',
    path: '/taxonomies',
    tag: 'Taxonomies',
    summary: 'Create an entry',
    access: 'taxonomy:manage',
    roles: SA_A,
    body: createTaxonomySchema,
    data: ref('TaxonomyDto'),
    status: 201,
    errors: { 409: 'TAXONOMY_KEY_TAKEN' },
  },
  {
    method: 'patch',
    path: '/taxonomies/{taxonomyId}',
    tag: 'Taxonomies',
    summary: 'Update label, description, active flag or order (key and type are immutable)',
    access: 'taxonomy:manage',
    roles: SA_A,
    params: taxonomyIdParams,
    body: updateTaxonomySchema,
    data: ref('TaxonomyDto'),
    errors: { 404: 'TAXONOMY_NOT_FOUND' },
  },
  {
    method: 'delete',
    path: '/taxonomies/{taxonomyId}',
    tag: 'Taxonomies',
    summary: 'Delete an unused entry',
    access: 'taxonomy:manage',
    roles: SA_A,
    params: taxonomyIdParams,
    errors: { 404: 'TAXONOMY_NOT_FOUND', 409: 'TAXONOMY_IN_USE' },
  },

  // ---- Doctors ----
  {
    method: 'get',
    path: '/doctors',
    tag: 'Doctors',
    summary: 'List / search / filter doctors',
    description: `Search \`q\` matches name words, hospital, email, phone and the \`DR-\` code by prefix. ${MULTI}`,
    access: 'doctor:read',
    roles: SA_A_V,
    query: listDoctorsQuerySchema,
    data: list('DoctorListItemDto'),
    meta: 'page',
  },
  {
    method: 'get',
    path: '/doctors/facets',
    tag: 'Doctors',
    summary: 'Filter options with counts (specializations, hospitals, statuses)',
    description: 'Cached for 5 minutes.',
    access: 'doctor:read',
    roles: SA_A_V,
    data: ref('DoctorFacetsDto'),
  },
  {
    method: 'get',
    path: '/doctors/options',
    tag: 'Doctors',
    summary: 'Doctor picker data (never INACTIVE)',
    access: 'doctor:read',
    roles: SA_A_V,
    query: doctorOptionsQuerySchema,
    data: list('DoctorOptionDto'),
  },
  {
    method: 'post',
    path: '/doctors',
    tag: 'Doctors',
    summary: 'Create a doctor',
    access: 'doctor:create',
    roles: SA_A,
    body: createDoctorSchema,
    data: ref('DoctorDto'),
    status: 201,
    errors: { 409: 'DOCTOR_EMAIL_TAKEN', 422: 'INVALID_TAXONOMY_VALUE' },
  },
  {
    method: 'get',
    path: '/doctors/{doctorId}',
    tag: 'Doctors',
    summary: 'Get a doctor',
    access: 'doctor:read',
    roles: SA_A_V,
    params: doctorIdParams,
    data: ref('DoctorDto'),
    errors: { 404: 'DOCTOR_NOT_FOUND' },
  },
  {
    method: 'patch',
    path: '/doctors/{doctorId}',
    tag: 'Doctors',
    summary: 'Update a doctor (send the current `version`)',
    access: 'doctor:update',
    roles: SA_A,
    params: doctorIdParams,
    body: updateDoctorSchema,
    data: ref('DoctorDto'),
    errors: { 404: 'DOCTOR_NOT_FOUND', 409: 'VERSION_CONFLICT, DOCTOR_EMAIL_TAKEN' },
  },
  {
    method: 'delete',
    path: '/doctors/{doctorId}',
    tag: 'Doctors',
    summary: 'Soft-delete a doctor (blocked while they have active patients)',
    access: 'doctor:delete',
    roles: SA_A,
    params: doctorIdParams,
    query: versionQuery,
    errors: { 404: 'DOCTOR_NOT_FOUND', 409: 'DOCTOR_HAS_ACTIVE_PATIENTS, VERSION_CONFLICT' },
  },
  {
    method: 'get',
    path: '/doctors/{doctorId}/patients',
    tag: 'Doctors',
    summary: "A doctor's patients (same filters as /patients)",
    description: MULTI,
    access: 'patient:read',
    roles: SA_A_V,
    params: doctorIdParams,
    query: listDoctorPatientsQuerySchema,
    data: list('PatientListItemDto'),
    meta: 'page',
    errors: { 404: 'DOCTOR_NOT_FOUND' },
  },
  {
    method: 'post',
    path: '/doctors/{doctorId}/patients',
    tag: 'Doctors',
    summary: 'Create a patient and assign them to this doctor',
    access: 'patient:create',
    roles: SA_A,
    params: doctorIdParams,
    body: createPatientUnderDoctorSchema,
    data: ref('PatientDto'),
    status: 201,
    errors: { 404: 'DOCTOR_NOT_FOUND', 422: 'INVALID_TAXONOMY_VALUE' },
  },
  {
    method: 'put',
    path: '/doctors/{doctorId}/patients/{patientId}',
    tag: 'Assignments',
    summary: 'Assign an existing patient to a doctor (idempotent)',
    description:
      '201 when the link is new, 200 when it already existed. A patient can have at most 10 doctors.',
    access: 'assignment:manage',
    roles: SA_A,
    params: doctorPatientParams,
    data: ref('AssignmentDto'),
    status: 201,
    errors: { 404: 'DOCTOR_NOT_FOUND, PATIENT_NOT_FOUND', 422: 'PATIENT_DOCTOR_LIMIT' },
  },
  {
    method: 'delete',
    path: '/doctors/{doctorId}/patients/{patientId}',
    tag: 'Assignments',
    summary: "Remove a patient from a doctor's list (ends the assignment, keeps history)",
    access: 'assignment:manage',
    roles: SA_A,
    params: doctorPatientParams,
    errors: { 404: 'ASSIGNMENT_NOT_FOUND, DOCTOR_NOT_FOUND, PATIENT_NOT_FOUND' },
  },

  // ---- Patients ----
  {
    method: 'get',
    path: '/patients',
    tag: 'Patients',
    summary: 'List / search / filter patients',
    description: `Search \`q\` matches name words, email, phone and the \`PT-\` code by prefix. Age filters are exact. ${MULTI}`,
    access: 'patient:read',
    roles: SA_A_V,
    query: listPatientsQuerySchema,
    data: list('PatientListItemDto'),
    meta: 'page',
  },
  {
    method: 'get',
    path: '/patients/options',
    tag: 'Patients',
    summary: 'Patient picker data ("add existing patient")',
    access: 'patient:read',
    roles: SA_A_V,
    query: patientOptionsQuerySchema,
    data: list('PatientOptionDto'),
  },
  {
    method: 'post',
    path: '/patients',
    tag: 'Patients',
    summary: 'Create a patient (optionally linked to 0–10 doctors, atomically)',
    access: 'patient:create',
    roles: SA_A,
    body: createPatientSchema,
    data: ref('PatientDto'),
    status: 201,
    errors: { 404: 'DOCTOR_NOT_FOUND', 422: 'INVALID_TAXONOMY_VALUE, PATIENT_DOCTOR_LIMIT' },
  },
  {
    method: 'get',
    path: '/patients/{patientId}',
    tag: 'Patients',
    summary: 'Get a patient (with active doctors)',
    access: 'patient:read',
    roles: SA_A_V,
    params: patientIdParams,
    data: ref('PatientDto'),
    errors: { 404: 'PATIENT_NOT_FOUND' },
  },
  {
    method: 'patch',
    path: '/patients/{patientId}',
    tag: 'Patients',
    summary: 'Update a patient (send the current `version`; doctors are managed via assignments)',
    access: 'patient:update',
    roles: SA_A,
    params: patientIdParams,
    body: updatePatientSchema,
    data: ref('PatientDto'),
    errors: { 404: 'PATIENT_NOT_FOUND', 409: 'VERSION_CONFLICT' },
  },
  {
    method: 'delete',
    path: '/patients/{patientId}',
    tag: 'Patients',
    summary: 'Soft-delete a patient and end all their assignments',
    access: 'patient:delete',
    roles: SA_A,
    params: patientIdParams,
    query: versionQuery,
    errors: { 404: 'PATIENT_NOT_FOUND', 409: 'VERSION_CONFLICT' },
  },
  {
    method: 'get',
    path: '/patients/{patientId}/assignments',
    tag: 'Patients',
    summary: 'Assignment history (active first, then ended, newest first)',
    access: 'patient:read',
    roles: SA_A_V,
    params: patientIdParams,
    data: list('AssignmentDto'),
    errors: { 404: 'PATIENT_NOT_FOUND' },
  },

  // ---- Analytics ----
  {
    method: 'get',
    path: '/analytics/summary',
    tag: 'Analytics',
    summary: 'Headline numbers with previous-period comparison',
    description: 'Defaults to the last 30 UTC days. Cached for 60 s (invalidated on writes).',
    access: 'analytics:read',
    roles: SA_A_V,
    query: summaryQuerySchema,
    data: ref('SummaryDto'),
    errors: { 422: 'INVALID_DATE_RANGE' },
  },
  {
    method: 'get',
    path: '/analytics/trends',
    tag: 'Analytics',
    summary: 'Gap-filled time series of patient intake or doctor onboarding',
    description:
      'Buckets start on the bucket date (weeks on Monday). Patient intake is a calendar date and is always bucketed in UTC; doctor onboarding honours `tz`.',
    access: 'analytics:read',
    roles: SA_A_V,
    query: trendsQuerySchema,
    data: ref('TrendDto'),
    errors: { 422: 'INVALID_DATE_RANGE (reversed, > 5 years, or more than 400 buckets)' },
  },
  {
    method: 'get',
    path: '/analytics/patients-per-doctor',
    tag: 'Analytics',
    summary: 'Busiest doctors and the workload histogram',
    access: 'analytics:read',
    roles: SA_A_V,
    query: patientsPerDoctorQuerySchema,
    data: ref('PatientsPerDoctorDto'),
  },
  {
    method: 'get',
    path: '/analytics/distribution',
    tag: 'Analytics',
    summary: 'Distribution by condition, severity, care status, gender, age group or specialization',
    description: 'Condition and specialization return the top 8 plus "Other".',
    access: 'analytics:read',
    roles: SA_A_V,
    query: distributionQuerySchema,
    data: ref('DistributionDto'),
  },

  // ---- Audit ----
  {
    method: 'get',
    path: '/audit-logs',
    tag: 'Audit',
    summary: 'Activity feed (cursor pagination, newest first)',
    description: 'Pass `meta.cursor.nextCursor` as `cursor` to get the next page.',
    access: 'audit:read',
    roles: SA_A,
    query: listAuditLogsQuerySchema,
    data: list('AuditLogDto'),
    meta: 'cursor',
  },
];

// ---------------------------------------------------------------------------------------------------------

/** Zod → JSON Schema (2020-12, which OpenAPI 3.1 uses natively). `input` side so transforms show what clients send. */
function toSchema(schema: ZodType): Json {
  const { $schema: _omit, ...rest } = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
    target: 'draft-2020-12',
  }) as Json;
  return rest;
}

function toParameters(where: 'query' | 'path', schema: ZodType): Json[] {
  const js = toSchema(schema) as { properties?: Record<string, Json>; required?: string[] };
  return Object.entries(js.properties ?? {}).map(([name, s]) => ({
    name,
    in: where,
    required: where === 'path' || (js.required ?? []).includes(name),
    schema: s,
  }));
}

const STATUS_TEXT: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  401: 'Not signed in or the token expired (AUTH_REQUIRED, AUTH_TOKEN_EXPIRED, AUTH_TOKEN_INVALID)',
  403: 'Not allowed (FORBIDDEN) or missing/invalid CSRF token (CSRF_INVALID)',
  404: 'Not found',
  409: 'Conflict',
  422: 'Validation failed (VALIDATION_FAILED, field details in `error.details`)',
  429: 'Rate limited (RATE_LIMITED); see the Retry-After header',
  500: 'Unexpected error (INTERNAL_ERROR)',
  503: 'Service unavailable',
};

function responses(op: Operation, secured: boolean): Record<string, Json> {
  const status = op.status ?? 200;
  const envelope: Record<string, Json> = {
    success: { const: true },
    statusCode: t.int(),
    message: t.str(),
  };
  if (op.data) envelope['data'] = op.data;
  if (op.meta === 'page') envelope['meta'] = t.obj({ pagination: ref('PaginationMeta') });
  if (op.meta === 'cursor') envelope['meta'] = t.obj({ cursor: ref('CursorMeta') });

  const out: Record<string, Json> = {
    [String(status)]: {
      description: STATUS_TEXT[status] ?? 'OK',
      content: {
        'application/json': {
          schema: t.obj(envelope, ['success', 'statusCode', 'message', ...(op.data ? ['data'] : [])]),
        },
      },
    },
  };
  if (op.method === 'put' && status === 201) {
    out['200'] = {
      description: 'Already assigned (idempotent repeat)',
      content: { 'application/json': { schema: t.obj({ ...envelope, data: op.data ?? {} }) } },
    };
  }

  const errorStatuses = new Set<number>([429, 500, ...Object.keys(op.errors ?? {}).map(Number)]);
  if (secured) {
    errorStatuses.add(401);
    errorStatuses.add(403);
  }
  if (op.body || op.query || op.params) errorStatuses.add(422);
  if (op.method !== 'get' && op.access === 'public') errorStatuses.add(403);

  for (const code of [...errorStatuses].sort()) {
    const detail = op.errors?.[code];
    out[String(code)] = {
      description: `${STATUS_TEXT[code] ?? 'Error'}${detail ? `: ${detail}` : ''}`,
      content: { 'application/json': { schema: ref('ApiError') } },
    };
  }
  return out;
}

function buildOperation(op: Operation): Json {
  const secured = op.access !== 'public';
  const unsafe = op.method !== 'get';
  const parameters = [
    ...(op.params ? toParameters('path', op.params) : []),
    ...(op.query ? toParameters('query', op.query) : []),
  ];
  const access =
    op.access === 'public'
      ? 'Public.'
      : op.access === 'auth'
        ? `Any signed-in user (${op.roles ?? SA_A_V}).`
        : `Requires \`${op.access}\` (${op.roles ?? SA_A_V}).`;
  return {
    tags: [op.tag],
    summary: op.summary,
    description: [op.description, access].filter(Boolean).join('\n\n'),
    operationId: `${op.method}${op.path.replace(/[^a-zA-Z0-9]+(.)?/g, (_m, c: string | undefined) => (c ?? '').toUpperCase())}`,
    ...(parameters.length > 0 && { parameters }),
    ...(op.body && {
      requestBody: { required: true, content: { 'application/json': { schema: toSchema(op.body) } } },
    }),
    responses: responses(op, secured),
    security: !secured
      ? []
      : unsafe
        ? [{ cookieAuth: [], csrfToken: [] }]
        : [{ cookieAuth: [] }, { bearerAuth: [] }],
  };
}

export function buildOpenApiDocument(): Json {
  const paths: Record<string, Record<string, Json>> = {};
  for (const op of OPERATIONS) {
    (paths[op.path] ??= {})[op.method] = buildOperation(op);
  }
  const tags = [...new Set(OPERATIONS.map((o) => o.tag))].map((name) => ({ name }));
  return {
    openapi: '3.1.0',
    info: {
      title: 'Crux Doctor Tracker API',
      version: '1.0.0',
      description: [
        'REST API for managing doctors, patients, their many-to-many assignments, analytics and an audit trail.',
        '',
        '**Authentication.** `POST /auth/login` sets HttpOnly cookies. Every POST/PUT/PATCH/DELETE must also send the CSRF token from `GET /auth/csrf` in the `X-CSRF-Token` header (double-submit cookie). `Authorization: Bearer <access token>` is accepted for GET requests.',
        '',
        '**Responses.** Success: `{ success, statusCode, message, data?, meta? }`. Errors: `{ success:false, statusCode, message, error:{ code, details? }, requestId }`.',
        '',
        '**Concurrency.** Doctors and patients carry a `version`; send it on PATCH/DELETE and handle `409 VERSION_CONFLICT`.',
      ].join('\n'),
    },
    servers: [{ url: '/api/v1' }],
    tags,
    paths,
    components: {
      schemas: COMPONENT_SCHEMAS,
      securitySchemes: {
        cookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'dt_at',
          description: 'Access token cookie set by login/refresh.',
        },
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'GET requests only.',
        },
        csrfToken: {
          type: 'apiKey',
          in: 'header',
          name: 'X-CSRF-Token',
          description: 'Value of the dt_csrf cookie.',
        },
      },
    },
  };
}

export const operationCount = OPERATIONS.length;
