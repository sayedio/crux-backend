# Crux Doctor Tracker: API

Crux Doctor Tracker is a secure admin portal for managing doctors and the patients they care for. This folder is
its backend: an Express 5 + TypeScript REST API on MongoDB (Mongoose) with cookie auth, role-based access, a
many-to-many care roster with full history, analytics and an audit trail.

Interactive API reference (Scalar): `http://localhost:4000/api/docs` ・ raw spec: `/api/docs/openapi.json`
(enabled by `API_DOCS_ENABLED=true`).

## Setup

Prerequisites: Node `>= 24.12`, a MongoDB 8 **replica set** (Atlas works; transactions are required).

```bash
npm install
cp .env.example .env          # then fill in MONGODB_URI, JWT_ACCESS_SECRET and the SEED_* values
npm run db:indexes            # create all indexes (autoIndex is off in production)
npm run user:super-admin      # create the super admin from SEED_SUPER_ADMIN_*
npm run db:seed               # optional: demo admin + viewer, 50 doctors, 5,000 patients, assignments
npm run dev                   # http://localhost:4000
```

| Script | What it does |
|---|---|
| `npm run dev` | `tsx watch src/server.ts` |
| `npm run build` | `tsup` → `dist/server.js` (ESM) and `dist/server.cjs` |
| `npm start` | `node dist/server.js` |
| `npm test` | Vitest against an in-memory MongoDB replica set (one database per test file) |
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / ESLint |
| `npm run db:seed[:reset]` | seed demo data (`--reset` refuses to run in production) |
| `npm run db:explain` | `explain()` of the 14 hot queries, proves index use |
| `npm run db:reconcile` | detects (and with `-- --fix` repairs) counter/array drift |

Environment variables are documented in [`.env.example`](.env.example). Secrets and the database URI only ever
live in `.env` (git-ignored).

## Architecture

```
request → request-id → logger → helmet → CORS → rate limit → CSRF → authenticate → authorize → validate
        → controller → service → repository → Mongoose model
                          └── domain events → audit log + cache invalidation
```

- Layers: `routes → controller → service → repository → model`. Zod schemas live in `src/shared/schemas` and are the
  single source of truth for validation **and** the OpenAPI document.
- Responses use one envelope: `{ success, statusCode, message, data?, meta? }`; errors are
  `{ success: false, statusCode, message, error: { code, details? }, requestId }`.
- Auth: short-lived access JWT (HS256, `dt_at`) + rotating refresh token (`dt_rt`, reuse detection) in httpOnly
  cookies, plus a double-submit CSRF cookie (`dt_csrf`, header `X-CSRF-Token`) for unsafe methods. `Authorization:
  Bearer` is also accepted for non-browser clients.
- Roles: `SUPER_ADMIN` (everything, user management), `ADMIN` (everything except users), `VIEWER` (read-only on
  doctors, patients, analytics, taxonomies).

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

Full request/response schemas, permissions and error codes are in the API reference.

## Technical decisions

1. **Many-to-many through an `assignments` collection, with denormalized `patients.doctorIds` and counters.**
   Assignments keep the full history (who, when, why it ended). The active set is mirrored onto the patient
   (`doctorIds`, `activeDoctorCount`) and the doctor (`activePatientCount`) so list pages, filters and sorting never
   need a `$lookup`. `assignmentService` is the only writer of those fields and does every change inside one
   transaction; a partial unique index (`uniq_active_pair`) makes double assignment impossible and a patient is
   capped at 10 doctors. `npm run db:reconcile` verifies the mirrors, `npm run db:explain` proves every list query
   uses an index.
2. **Serverless-safe by construction.** The Express app is exported and only listens outside Vercel; the Mongo
   connection is cached and opened lazily; domain events are awaited so the audit trail is written before the
   function freezes; there is no background worker.
3. **Soft delete + optimistic concurrency.** Deleted records are hidden by a Mongoose plugin (unless
   `withDeleted`), every update/delete carries the `version` the client saw and a stale write answers `409
   VERSION_CONFLICT`.

## Deploying to Vercel

`vercel.json` routes everything to `dist/server.js`, which is produced by `npm run build` (set it as the build
command). Set every variable from `.env.example` in the Vercel dashboard (use `COOKIE_SECURE=true`,
`TRUST_PROXY=1`, and your frontend origin in `CORS_ORIGINS`). Run `npm run db:indexes` once against the
production database. The in-memory cache and rate-limit store are per function instance.

## Demo credentials

Created by `npm run user:super-admin` / `npm run db:seed` from the `SEED_*` values in your `.env`
(`superadmin@example.com`, `admin@example.com`, `viewer@example.com` with the defaults in `.env.example`).
