/**
 * Idempotent seed.
 *   - upserts the taxonomies, the super admin (SEED_SUPER_ADMIN_*) and optional demo admin/viewer (SEED_DEMO_*)
 *   - ONLY when there are no doctors yet: 50 doctors, 5,000 patients, ~8,000 assignments (faker seed 42)
 *
 *   npm run db:seed
 *   npm run db:seed:reset                (drops doctors/patients/assignments/audit logs/counters first;
 *                                         refused when NODE_ENV=production)
 *   npm run db:seed -- --doctors 10 --patients 200      (smaller dataset)
 *   npm run db:seed -- --no-demo-data                   (taxonomies + users only)
 */
import { env, isProduction } from '../src/config/env';
import { connectDb, disconnectDb } from '../src/core/db/connection';
import { allModels } from '../src/core/db/models';
import { hashPassword, passwordContainsEmailLocalPart } from '../src/core/security/password';
import { AssignmentModel } from '../src/modules/assignments/assignment.model';
import { AuditLogModel } from '../src/modules/audit/audit.model';
import { DoctorModel } from '../src/modules/doctors/doctor.model';
import { PatientModel } from '../src/modules/patients/patient.model';
import { TaxonomyModel } from '../src/modules/taxonomies/taxonomy.model';
import { TAXONOMY_SEED } from '../src/modules/taxonomies/taxonomy.seed';
import { UserModel } from '../src/modules/users/user.model';
import { CounterModel } from '../src/core/db/counter.model';
import { createUserSchema, type Role, type TaxonomyType } from '../src/shared';
import { DEFAULT_SIZES, seedDomainData } from './lib/seed-data';

const flag = (name: string) => process.argv.includes(`--${name}`);
const numArg = (name: string, fallback: number): number => {
  const i = process.argv.indexOf(`--${name}`);
  const n = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

async function seedTaxonomies(): Promise<void> {
  const ops = (Object.keys(TAXONOMY_SEED) as TaxonomyType[]).flatMap((type) =>
    TAXONOMY_SEED[type].map(([key, label], sortOrder) => ({
      updateOne: {
        filter: { type, key },
        update: { $setOnInsert: { type, key, label, sortOrder, isActive: true } },
        upsert: true,
      },
    })),
  );
  const res = await TaxonomyModel.bulkWrite(ops);
  console.log(`taxonomies: ${res.upsertedCount} added, ${ops.length - res.upsertedCount} already present`);
}

async function ensureUser(
  label: string,
  role: Role,
  name: string,
  email: string | undefined,
  password: string | undefined,
  required: boolean,
) {
  if (!email || !password) {
    if (required) throw new Error(`${label}: set the email and password in .env (see .env.example)`);
    console.log(`${label}: skipped (not configured)`);
    return null;
  }
  const parsed = createUserSchema.safeParse({ name, email: email.trim().toLowerCase(), password, role });
  if (!parsed.success || passwordContainsEmailLocalPart(password, email)) {
    const why = parsed.success
      ? 'must not contain the email name'
      : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    if (required) throw new Error(`${label}: invalid credentials in .env (${why})`);
    console.log(`${label}: skipped, invalid credentials in .env (${why})`);
    return null;
  }
  const existing = await UserModel.findOne({ email: parsed.data.email });
  if (existing) {
    console.log(`${label}: ${parsed.data.email} already exists (unchanged)`);
    return existing;
  }
  const created = await UserModel.create({
    name: parsed.data.name,
    email: parsed.data.email,
    passwordHash: await hashPassword(parsed.data.password),
    role,
  });
  console.log(`${label}: created ${parsed.data.email}`);
  return created;
}

async function main(): Promise<void> {
  const reset = flag('reset');
  if (reset && isProduction) {
    console.error('Refusing --reset when NODE_ENV=production.');
    process.exit(1);
  }
  const started = Date.now();
  await connectDb();
  console.log(`database: ${(await import('mongoose')).default.connection.name}`);
  await Promise.all(allModels().map((m) => m.createIndexes()));

  if (reset) {
    await Promise.all(
      [DoctorModel, PatientModel, AssignmentModel, AuditLogModel, CounterModel].map((m) =>
        m.collection.deleteMany({}),
      ),
    );
    console.log('reset: doctors, patients, assignments, audit logs and counters cleared');
  }

  await seedTaxonomies();
  const superAdmin = await ensureUser(
    'super admin',
    'SUPER_ADMIN',
    process.env['SEED_SUPER_ADMIN_NAME'] ?? 'Super Admin',
    process.env['SEED_SUPER_ADMIN_EMAIL'],
    process.env['SEED_SUPER_ADMIN_PASSWORD'],
    true,
  );
  await ensureUser(
    'demo admin',
    'ADMIN',
    'Demo Admin',
    process.env['SEED_DEMO_ADMIN_EMAIL'],
    process.env['SEED_DEMO_ADMIN_PASSWORD'],
    false,
  );
  await ensureUser(
    'demo viewer',
    'VIEWER',
    'Demo Viewer',
    process.env['SEED_DEMO_VIEWER_EMAIL'],
    process.env['SEED_DEMO_VIEWER_PASSWORD'],
    false,
  );

  if (flag('no-demo-data')) {
    console.log('demo data: skipped (--no-demo-data)');
  } else if ((await DoctorModel.collection.countDocuments({})) > 0) {
    console.log('demo data: skipped (doctors already exist; use db:seed:reset to start over)');
  } else if (superAdmin) {
    const sizes = {
      doctors: numArg('doctors', DEFAULT_SIZES.doctors),
      patients: numArg('patients', DEFAULT_SIZES.patients),
    };
    const result = await seedDomainData(sizes, superAdmin._id);
    const r = result.reconcile;
    console.log(
      `demo data: ${result.doctors} doctors, ${result.patients} patients, ${result.assignments} assignments`,
    );
    console.log(
      `reconcile: patient drift ${r.patientDrift}, doctor drift ${r.doctorDrift}, orphan assignments ${r.orphanAssignments}`,
    );
    if (r.patientDrift + r.doctorDrift + r.orphanAssignments > 0) {
      console.error(r.samples.join('\n'));
      throw new Error('Seeded counters do not match the assignments (this is a bug in the seed).');
    }
  }
  console.log(`done in ${((Date.now() - started) / 1000).toFixed(1)}s (${env.NODE_ENV})`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
