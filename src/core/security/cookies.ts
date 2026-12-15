import type { CookieOptions, Response } from 'express';
import { AUTH_COOKIE_PATH, COOKIES } from '@/config/constants';
import { env } from '@/config/env';

const base = (): Pick<CookieOptions, 'secure' | 'domain'> => ({
  secure: env.COOKIE_SECURE,
  ...(env.COOKIE_DOMAIN && { domain: env.COOKIE_DOMAIN }),
});

const accessOptions = (maxAgeSec: number): CookieOptions => ({
  ...base(),
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  maxAge: maxAgeSec * 1000,
});

const refreshOptions = (maxAgeSec: number): CookieOptions => ({
  ...base(),
  httpOnly: true,
  sameSite: 'strict',
  path: AUTH_COOKIE_PATH,
  maxAge: maxAgeSec * 1000,
});

const csrfOptions = (maxAgeSec: number): CookieOptions => ({
  ...base(),
  httpOnly: false, // the frontend reads it and echoes it in the X-CSRF-Token header
  sameSite: 'lax',
  path: '/',
  maxAge: maxAgeSec * 1000,
});

export interface AuthCookieValues {
  accessToken: string;
  accessMaxAgeSec: number;
  refreshToken: string;
  refreshMaxAgeSec: number;
  csrfToken: string;
}

export function setAuthCookies(res: Response, v: AuthCookieValues): void {
  res.cookie(COOKIES.ACCESS, v.accessToken, accessOptions(v.accessMaxAgeSec));
  res.cookie(COOKIES.REFRESH, v.refreshToken, refreshOptions(v.refreshMaxAgeSec));
  res.cookie(COOKIES.CSRF, v.csrfToken, csrfOptions(v.refreshMaxAgeSec));
}

export function setCsrfCookie(res: Response, token: string, maxAgeSec: number): void {
  res.cookie(COOKIES.CSRF, token, csrfOptions(maxAgeSec));
}

export function clearAuthCookies(res: Response): void {
  const { maxAge: _a, ...access } = accessOptions(0);
  const { maxAge: _r, ...refresh } = refreshOptions(0);
  const { maxAge: _c, ...csrf } = csrfOptions(0);
  res.clearCookie(COOKIES.ACCESS, access);
  res.clearCookie(COOKIES.REFRESH, refresh);
  res.clearCookie(COOKIES.CSRF, csrf);
}
