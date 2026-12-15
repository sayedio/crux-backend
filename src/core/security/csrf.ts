import { timingSafeEqual } from 'node:crypto';
import { generateOpaqueToken } from './tokens';

export const issueCsrfToken = (): string => generateOpaqueToken();

/** Constant-time comparison; different lengths never match. */
export function csrfTokensMatch(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Cookie values we are willing to reuse as a CSRF token (guards against junk/oversized cookies). */
export const isWellFormedCsrfToken = (v: unknown): v is string =>
  typeof v === 'string' && /^[\w-]{32,128}$/.test(v);
