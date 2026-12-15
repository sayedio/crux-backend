import argon2 from 'argon2';

/** OWASP baseline for argon2id. */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string): Promise<string> => argon2.hash(password, OPTIONS);

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export const needsRehash = (hash: string): boolean => argon2.needsRehash(hash, OPTIONS);

let dummyHash: Promise<string> | undefined;
/**
 * Verified against when the email is unknown so response time doesn't reveal which emails exist.
 */
export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword('dummy-password-for-constant-time');
  await verifyPassword(await dummyHash, password);
}

/** Policy beyond the shared schema: the password must not contain the email's local part. */
export function passwordContainsEmailLocalPart(password: string, email: string): boolean {
  const local = (email.split('@')[0] ?? '').toLowerCase();
  return local.length >= 3 && password.toLowerCase().includes(local);
}
