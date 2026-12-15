import { LIMITS } from '@/config/constants';

/** Case- and accent-insensitive normal form used for sort keys and search tokens. */
export function normalizeText(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Alphanumeric words of a normalized string. */
export function words(s: string): string[] {
  return normalizeText(s)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 1);
}

/** URL-safe grouping key: "City  Hospital" and "city hospital" share `city-hospital`. */
export function slugKey(s: string): string {
  return words(s).join('-').slice(0, 120);
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function phoneTokens(phone: string): string[] {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return [];
  return digits.length > 10 ? [digits, digits.slice(-10)] : [digits];
}

function emailTokens(email: string): string[] {
  const lower = email.toLowerCase();
  const local = lower.split('@')[0] ?? '';
  return [local, lower];
}

function finalizeTokens(tokens: string[]): string[] {
  return [...new Set(tokens.filter(Boolean).map((t) => t.slice(0, LIMITS.MAX_TOKEN_LENGTH)))].slice(
    0,
    LIMITS.MAX_SEARCH_TOKENS,
  );
}

const codeDigits = (code: string): string => code.replace(/\D/g, '');

export function buildDoctorSearchTokens(d: {
  name: string;
  hospital: string;
  email: string;
  phone: string;
  code: string;
}): string[] {
  return finalizeTokens([
    ...words(d.name),
    ...words(d.hospital),
    ...emailTokens(d.email),
    ...phoneTokens(d.phone),
    d.code.toLowerCase(),
    codeDigits(d.code),
  ]);
}

export function buildPatientSearchTokens(p: {
  name: string;
  email?: string | null | undefined;
  phone: string;
  code: string;
}): string[] {
  return finalizeTokens([
    ...words(p.name),
    ...(p.email ? emailTokens(p.email) : []),
    ...phoneTokens(p.phone),
    p.code.toLowerCase(),
    codeDigits(p.code),
  ]);
}

/**
 * Prefix regex for one term. Phone-like digit strings with a leading zero (local format, e.g. 01712345678)
 * also match the international digits (8801712345678 / last-10 1712345678) by making the zero optional.
 */
function termRegex(term: string): RegExp {
  if (/^0\d{7,}$/.test(term)) return new RegExp(`^0*${escapeRegex(term.replace(/^0+/, ''))}`);
  return new RegExp(`^${escapeRegex(term)}`);
}

/** Whitespace-separated terms; anything containing "@" is kept whole so partial emails match the email token. */
function searchTerms(q: string): string[] {
  return normalizeText(q)
    .split(' ')
    .flatMap((part) => (part.includes('@') ? [part.replace(/[^a-z0-9@._+-]/g, '')] : words(part)))
    .filter(Boolean);
}

const CODE_QUERY = /^(DR|PT)-?(\d{1,6})$/i;

/**
 * Mongo filter fragment for the `q` search box.
 * - `DR-42` / `pt000123` → exact (zero-padded) code lookup
 * - otherwise every term must prefix-match one of the document's `searchTokens` (index-backed)
 * Returns an empty object when there is nothing to search for.
 */
export function searchFilter(q: string | undefined): Record<string, unknown> {
  if (!q) return {};
  const trimmed = q.trim();
  const codeMatch = CODE_QUERY.exec(trimmed);
  if (codeMatch) {
    const prefix = (codeMatch[1] ?? '').toUpperCase();
    return { code: `${prefix}-${(codeMatch[2] ?? '').padStart(6, '0')}` };
  }
  const terms = searchTerms(trimmed).slice(0, LIMITS.MAX_SEARCH_TERMS);
  // Punctuation-only input matches nothing (rather than everything).
  if (terms.length === 0) return { searchTokens: { $in: [] } };
  return { searchTokens: { $all: terms.map(termRegex) } };
}
