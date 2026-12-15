/**
 * Recomputes patients.doctorIds / activeDoctorCount and doctors.activePatientCount from ACTIVE assignments.
 * Dry-run by default (prints the drift); `--fix` writes the corrections. Exit code 1 if drift was found
 * and not fixed.
 *
 *   npm run db:reconcile
 *   npm run db:reconcile -- --fix
 */
import { connectDb, disconnectDb } from '../src/core/db/connection';
import { reconcileAssignments } from '../src/modules/assignments/assignment.reconcile';

async function main(): Promise<void> {
  const fix = process.argv.includes('--fix');
  await connectDb();
  const r = await reconcileAssignments({ fix });
  console.log(
    `checked ${r.patientsChecked} patients, ${r.doctorsChecked} doctors | drift: patients ${r.patientDrift}, doctors ${r.doctorDrift}, orphan assignments ${r.orphanAssignments}`,
  );
  for (const line of r.samples) console.log(`  - ${line}`);
  const drift = r.patientDrift + r.doctorDrift + r.orphanAssignments;
  if (drift === 0) console.log('No drift.');
  else if (fix) console.log('Fixed.');
  else {
    console.log('Dry run: re-run with --fix to apply.');
    process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
