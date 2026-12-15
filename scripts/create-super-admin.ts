/**
 * Creates (or promotes) a super admin. Production bootstrap helper.
 *
 *   npm run user:super-admin -- --email you@example.com --name "Your Name"
 *
 * Password: SEED_SUPER_ADMIN_PASSWORD from the environment, otherwise a hidden prompt.
 * The password is never printed.
 */
import { createInterface } from 'node:readline';
import { env } from '../src/config/env';
import { connectDb, disconnectDb } from '../src/core/db/connection';
import { hashPassword, passwordContainsEmailLocalPart } from '../src/core/security/password';
import { UserModel } from '../src/modules/users/user.model';
import { createUserSchema } from '../src/shared';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = process.stdout as NodeJS.WriteStream;
    const original = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput;
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.includes(question)) original.call(rl, s);
      else out.write('');
    };
    rl.question(question, (answer) => {
      rl.close();
      out.write('\n');
      resolve(answer);
    });
  });
}

async function main(): Promise<void> {
  const email = (arg('email') ?? process.env['SEED_SUPER_ADMIN_EMAIL'] ?? '').trim().toLowerCase();
  const name = arg('name') ?? process.env['SEED_SUPER_ADMIN_NAME'] ?? 'Super Admin';
  const password =
    process.env['SEED_SUPER_ADMIN_PASSWORD'] ?? (process.stdin.isTTY ? await promptHidden('Password: ') : '');

  const parsed = createUserSchema.safeParse({ name, email, password, role: 'SUPER_ADMIN' });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) console.error(`- ${issue.path.join('.')}: ${issue.message}`);
    process.exit(1);
  }
  if (passwordContainsEmailLocalPart(parsed.data.password, parsed.data.email)) {
    console.error('- password: must not contain the email name');
    process.exit(1);
  }

  await connectDb();
  await UserModel.createIndexes();
  const passwordHash = await hashPassword(parsed.data.password);
  const existing = await UserModel.findOne({ email: parsed.data.email });
  if (existing) {
    await UserModel.updateOne(
      { _id: existing._id },
      {
        $set: {
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
          passwordHash,
          passwordChangedAt: new Date(),
          failedLoginCount: 0,
          lockedUntil: null,
        },
        $inc: { tokenVersion: 1 },
      },
    );
    console.log(`Promoted existing user ${parsed.data.email} to SUPER_ADMIN (password updated).`);
  } else {
    await UserModel.create({
      name: parsed.data.name,
      email: parsed.data.email,
      passwordHash,
      role: 'SUPER_ADMIN',
    });
    console.log(`Created SUPER_ADMIN ${parsed.data.email} in database "${env.NODE_ENV}".`);
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
