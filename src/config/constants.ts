export const COOKIES = {
  ACCESS: 'dt_at',
  REFRESH: 'dt_rt',
  CSRF: 'dt_csrf',
} as const;

export const CSRF_HEADER = 'x-csrf-token';
export const AUTH_COOKIE_PATH = '/api/v1/auth';

export const API_PREFIX = '/api/v1';

export const PAGINATION = {
  DEFAULT_PER_PAGE: 20,
  MAX_PER_PAGE: 100,
  MAX_PAGE: 10_000,
} as const;

export const AUTH = {
  MAX_FAILED_LOGINS: 10,
  LOCK_MINUTES: 15,
  /** A refresh token rotated less than this long ago is treated as a parallel-request race, not theft. */
  REFRESH_RACE_WINDOW_MS: 15_000,
  USER_CACHE_TTL_MS: 30_000,
} as const;

export const LIMITS = {
  MAX_ACTIVE_DOCTORS_PER_PATIENT: 10,
  MAX_SEARCH_TERMS: 5,
  MAX_SEARCH_TOKENS: 40,
  MAX_TOKEN_LENGTH: 40,
  MAX_RANGE_YEARS: 5,
  MAX_TREND_BUCKETS: 400,
  JSON_BODY: '100kb',
} as const;

export const CACHE_TTL_SECONDS = {
  ANALYTICS: 60,
  FACETS: 300,
  TAXONOMIES: 300,
} as const;

export const RATE_TIERS = {
  global: { windowMs: 15 * 60_000, limit: 1000 },
  loginByAccount: { windowMs: 15 * 60_000, limit: 5 },
  loginByIp: { windowMs: 15 * 60_000, limit: 30 },
  refresh: { windowMs: 15 * 60_000, limit: 60 },
  authSensitive: { windowMs: 60 * 60_000, limit: 5 },
  read: { windowMs: 60_000, limit: 300 },
  write: { windowMs: 60_000, limit: 60 },
  analytics: { windowMs: 60_000, limit: 60 },
  admin: { windowMs: 60_000, limit: 30 },
} as const;
export type RateTier = keyof typeof RATE_TIERS;
