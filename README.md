<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/crux-logo-dark.svg">
    <img src="docs/brand/crux-logo.svg" alt="Crux Doctor Tracker" width="220">
  </picture>
</p>

# Crux Doctor Tracker: API

Crux Doctor Tracker is my submission for the Doctor Tracker full-stack assessment. This repository is the
**backend**: a standalone Express 5 + TypeScript REST API on MongoDB (Mongoose). The Next.js web client lives in its
own repository (see [Related repositories](#related-repositories)).

## Description

Crux Doctor Tracker is a secure admin portal for managing doctors and the patients they care for: fast search and
filters over thousands of records, a many-to-many care roster with full history, and a dashboard that turns the census
into decisions. This API provides cookie-based authentication with refresh rotation, role-based access control,
validated and indexed list endpoints, aggregation endpoints for the dashboard, and an audit trail of every change.

| | |
|---|---|
| Live API | https://crux-api-pro.vercel.app |
| Stack | Node 24, Express 5, TypeScript, Mongoose 9 on MongoDB 8, Zod 4, argon2, jose, Vitest |
| Interactive reference | Scalar at `/api/docs`, raw spec at `/api/docs/openapi.json` (when `API_DOCS_ENABLED=true`) |

## Setup guide

Prerequisites: Node `>= 24.12` and a MongoDB 8 **replica set** (Atlas works; transactions are required).

```bash
npm install
cp .env.example .env          # then fill in MONGODB_URI, JWT_ACCESS_SECRET and the SEED_* values
npm run db:indexes            # create all indexes (autoIndex is off in production)
npm run user:super-admin      # create the super admin from SEED_SUPER_ADMIN_*
npm run db:seed               # optional: demo admin + viewer, 50 doctors, 5,000 patients, assignments
npm run dev                   # http://localhost:4000
```

Then start the web client and point its `API_INTERNAL_URL` at `http://localhost:4000`.

`.env.example` (secrets and the database URI only ever live in `.env`, which is git-ignored):

```bash
NODE_ENV=development
PORT=4000
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster-host>/doctor_tracker?retryWrites=true&w=majority

JWT_ACCESS_SECRET=replace-with-at-least-32-random-characters
JWT_ISSUER=doctor-tracker-api
JWT_AUDIENCE=doctor-tracker-web
ACCESS_TOKEN_TTL_SECONDS=900
REFRESH_TOKEN_TTL_DAYS=7
REFRESH_TOKEN_REMEMBER_TTL_DAYS=30

COOKIE_SECURE=false            # true in production (HTTPS)
CORS_ORIGINS=http://localhost:3000
TRUST_PROXY=1                  # reverse-proxy hops in front of the API (Vercel = 1)

LOG_LEVEL=debug
AUDIT_LOG_RETENTION_DAYS=365
API_DOCS_ENABLED=true
RATE_LIMIT_MULTIPLIER=1        # multiplies every rate limit

# Used only by the seed and super-admin scripts
SEED_SUPER_ADMIN_NAME=Super Admin
SEED_SUPER_ADMIN_EMAIL=superadmin@example.com
SEED_SUPER_ADMIN_PASSWORD=change-me-to-a-long-password-1
SEED_DEMO_ADMIN_EMAIL=admin@example.com
SEED_DEMO_ADMIN_PASSWORD=change-me-too-123456
SEED_DEMO_VIEWER_EMAIL=viewer@example.com
SEED_DEMO_VIEWER_PASSWORD=change-me-as-well-123
```

| Script | What it does |
|---|---|
| `npm run dev` | `tsx watch src/server.ts` |
| `npm run build` | `tsup` to `dist/server.js` (ESM) and `dist/server.cjs` |
| `npm start` | `node dist/server.js` |
| `npm test` | Vitest against an in-memory MongoDB replica set (one database per test file) |
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / ESLint |
| `npm run db:seed[:reset]` | seed demo data (`--reset` refuses to run in production) |
| `npm run db:explain` | `explain()` of the 14 hot queries, proves index use |
| `npm run db:reconcile` | detects (and with `-- --fix` repairs) counter and array drift |

## System architecture

```mermaid
flowchart LR
  Browser["Browser"] -- "same-origin /api/v1" --> Web["Next.js web client<br/>(rewrite + server fetch)"]
  Web -- "REST, cookies, CSRF header" --> MW
  subgraph API["Express 5 API"]
    MW["request-id, logger, helmet, CORS,<br/>rate limit, CSRF, authenticate,<br/>authorize, validate"]
    MOD["controller, service, repository<br/>auth, users, taxonomies, doctors,<br/>patients, assignments, analytics, audit"]
    EV["domain events<br/>audit log, cache invalidation"]
    MW --> MOD --> EV
  end
  MOD --> DB[("MongoDB 8<br/>replica set")]
  EV --> DB
```

### Request walkthrough

**Login.** `GET /auth/csrf` issues a CSRF cookie. `POST /auth/login` checks the password (argon2id, with lockout after
repeated failures) and answers with three cookies: a short-lived access JWT (`dt_at`), a rotating refresh token
(`dt_rt`, stored hashed in `sessions`, reuse detection revokes the whole family) and the CSRF cookie (`dt_csrf`).

**A list request.** `GET /patients?severity=HIGH&q=ann&page=2` passes the middleware chain, the Zod query schema
validates and coerces the parameters, the service builds one indexed Mongo query (filters, a normalized search
token prefix match, a sort that has a matching index, and `skip`/`limit` with a total), and the controller wraps the result in the
standard envelope with `meta.pagination`.

**A mutation.** `POST /doctors/:id/patients` runs inside one transaction: it validates the 10 doctor cap, inserts the
assignment, updates the denormalized `doctorIds` and counters, and bumps versions. After commit, a domain event writes
the audit entry and invalidates the cached analytics, so the dashboard reflects the change on the next read.

### Layers and conventions

- `routes -> controller -> service -> repository -> model`. Zod schemas live in `src/shared/schemas` and are the
  single source of truth for validation **and** the OpenAPI document.
- One response envelope: `{ success, statusCode, message, data?, meta? }`. Errors are
  `{ success: false, statusCode, message, error: { code, details? }, requestId }`. Services throw `AppError`, and one
  central handler turns it into JSON, so controllers have no try/catch.
- Auth: access JWT (HS256, `dt_at`) + rotating refresh token (`dt_rt`) in httpOnly cookies, plus a double-submit CSRF
  cookie (`dt_csrf`, header `X-CSRF-Token`) for unsafe methods. `Authorization: Bearer` is also accepted for
  non-browser clients.
- Roles: `SUPER_ADMIN` (everything, user management), `ADMIN` (everything except users), `VIEWER` (read only on doctors,
  patients, analytics and taxonomies).

### Data model

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : "signs in with"
  USERS ||--o{ AUDIT_LOGS : performs
  DOCTORS ||--o{ ASSIGNMENTS : has
  PATIENTS ||--o{ ASSIGNMENTS : has
  PATIENTS }o..o{ DOCTORS : "doctorIds cache of active assignments"
  TAXONOMIES ||--o{ DOCTORS : "specialization key"
  TAXONOMIES ||--o{ PATIENTS : "condition key"

  USERS { string email UK string role string status int tokenVersion }
  SESSIONS { objectId userId string tokenHash UK string familyId date expiresAt }
  DOCTORS { string code UK string name string specialization string hospital string email UK string status int activePatientCount int version }
  PATIENTS { string code UK string name string condition string severity string careStatus date intakeDate int activeDoctorCount int version }
  ASSIGNMENTS { objectId doctorId objectId patientId date assignedAt date endedAt }
  TAXONOMIES { string type string key UK string label boolean active }
  AUDIT_LOGS { objectId actorId string action string entityType date createdAt }
```

A partial unique index (`uniq_active_pair`) allows one active assignment per doctor and patient pair, while ended
assignments stay as history.

### Endpoints (all under `/api/v1`)

| Area | Endpoints |
|---|---|
| Health | `GET /health/live`, `GET /health/ready` |
| Auth | `GET /auth/csrf`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/me`, `PATCH /auth/me/password` |
| Users (super admin) | `GET/POST /users`, `GET/PATCH /users/:userId`, `POST /users/:userId/password` |
| Taxonomies | `GET/POST /taxonomies`, `PATCH/DELETE /taxonomies/:taxonomyId` |
| Doctors | `GET/POST /doctors`, `GET /doctors/facets`, `GET /doctors/options`, `GET/PATCH/DELETE /doctors/:doctorId` |
| Patients | `GET/POST /patients`, `GET /patients/options`, `GET/PATCH/DELETE /patients/:patientId`, `GET /patients/:patientId/assignments` |
| Care roster | `GET/POST /doctors/:doctorId/patients`, `PUT/DELETE /doctors/:doctorId/patients/:patientId` |
| Analytics | `GET /analytics/summary`, `/trends`, `/patients-per-doctor`, `/distribution` |
| Audit | `GET /audit-logs` |

Full request and response schemas, permissions and error codes are in the API reference.

## Technical decisions

### 1. Many-to-many through an `assignments` collection, with denormalized `patients.doctorIds` and counters

A doctor has many patients and a patient can have many doctors, and the client needs history (who cared for whom, and
until when). Embedding arrays on one side loses history and makes the other side slow, and a `$lookup` on every list
request does not scale to thousands of rows with filters and sorting.

So assignments are their own collection and keep the full history. The **active** set is mirrored onto the patient
(`doctorIds`, `activeDoctorCount`) and onto the doctor (`activePatientCount`). List pages, filters (for example
"patients of this doctor" or "no doctor yet") and sorting ("most patients") then read one collection with one index and
never join. `assignmentService` is the only writer of those mirrors and changes everything inside a single transaction,
so a failure leaves nothing half done. The partial unique index makes double assignment impossible, and a patient is
capped at 10 doctors. `npm run db:reconcile` verifies the mirrors and `npm run db:explain` runs `explain("executionStats")`
on the 14 hot queries and exits non-zero if any plan contains a `COLLSCAN`.

The cost is write complexity, which is why exactly one service owns it and one test suite hammers it.

### 2. Serverless-safe by construction, with soft delete and optimistic concurrency

The Express app is exported and only listens outside Vercel, the Mongo connection is cached and opened lazily, domain
events are awaited so the audit trail is written before the function freezes, and there is no background worker.
Deleted doctors and patients are hidden by a Mongoose plugin (unless `withDeleted`), so medical records stay
recoverable and auditable. Every update and delete carries the `version` the client saw, and a stale write answers
`409 VERSION_CONFLICT`, which the web client turns into a "changed by someone else" dialog instead of silently
overwriting.

## Visual evidence

This repository is the API, so the interface screenshots (desktop and mobile, light and dark) are in the web client's
README. A real list response from the deployed API looks like this:

```http
GET /api/v1/patients?severity=CRITICAL&perPage=2
```

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Patients retrieved",
  "data": [{ "code": "PT-004981", "name": "...", "severity": "CRITICAL", "careStatus": "ADMITTED", "activeDoctorCount": 2 }],
  "meta": { "pagination": { "page": 1, "perPage": 2, "total": 285, "totalPages": 143 } }
}
```

## Deploying to Vercel

`vercel.json` routes everything to `dist/server.js`, which is produced by `npm run build` (set it as the build
command). Set every variable from `.env.example` in the Vercel dashboard (use `COOKIE_SECURE=true`, `TRUST_PROXY=1`,
and your frontend origin in `CORS_ORIGINS`). Run `npm run db:indexes` once against the production database. The
in-memory cache and rate-limit store are per function instance.

The web client reaches this API through its own origin (a Next.js rewrite), so every browser user shares the web
server's IP for rate limiting. If you expect many concurrent users, raise `RATE_LIMIT_MULTIPLIER`.

## Credentials

Created by `npm run user:super-admin` and `npm run db:seed` from the `SEED_*` values in your `.env`.

| Role | Email | Password |
|---|---|---|
| Super admin | `superadmin@example.com` | `SEED_SUPER_ADMIN_PASSWORD` |
| Admin | `admin@example.com` | `SEED_DEMO_ADMIN_PASSWORD` |
| Viewer | `viewer@example.com` | `SEED_DEMO_VIEWER_PASSWORD` |

The reviewer credentials for the deployed instance are included in the submission message.

## Related repositories

- **Web client:** the Next.js 16 app that consumes this API, with the design system, screenshots and its own README.
