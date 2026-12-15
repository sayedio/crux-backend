import type { Request, Response } from 'express';
import { COOKIES } from '@/config/constants';
import { env } from '@/config/env';
import { authOf, clientInfo } from '@/core/http/actor';
import { sendSuccess } from '@/core/http/response';
import { getValidated } from '@/core/http/validated';
import { clearAuthCookies, setAuthCookies, setCsrfCookie } from '@/core/security/cookies';
import { isWellFormedCsrfToken, issueCsrfToken } from '@/core/security/csrf';
import { changePasswordSchema, loginSchema } from '@/shared';
import { authService, type AuthResult } from './auth.service';

const refreshCookie = (req: Request): string | undefined => {
  const v: unknown = req.cookies?.[COOKIES.REFRESH];
  return typeof v === 'string' && v ? v : undefined;
};

function respondWithSession(res: Response, result: AuthResult, message: string): void {
  setAuthCookies(res, result.tokens);
  sendSuccess(res, { message, data: result.session });
}

export const authController = {
  /** Issues (or re-uses) the CSRF cookie so the login page can submit. */
  async csrf(req: Request, res: Response) {
    const existing: unknown = req.cookies?.[COOKIES.CSRF];
    const token = isWellFormedCsrfToken(existing) ? existing : issueCsrfToken();
    setCsrfCookie(res, token, env.REFRESH_TOKEN_TTL_DAYS * 86_400);
    sendSuccess(res, { message: 'CSRF token issued', data: { csrfToken: token } });
  },

  async login(req: Request, res: Response) {
    const body = getValidated(req, 'body', loginSchema);
    const result = await authService.login(body, clientInfo(req));
    respondWithSession(res, result, 'Signed in');
  },

  async refresh(req: Request, res: Response) {
    const result = await authService.refresh(refreshCookie(req), clientInfo(req));
    respondWithSession(res, result, 'Session refreshed');
  },

  async logout(req: Request, res: Response) {
    await authService.logout(refreshCookie(req), clientInfo(req));
    clearAuthCookies(res);
    sendSuccess(res, { message: 'Signed out' });
  },

  async logoutAll(req: Request, res: Response) {
    await authService.logoutAll(authOf(req).userId, clientInfo(req));
    clearAuthCookies(res);
    sendSuccess(res, { message: 'Signed out of all devices' });
  },

  async me(req: Request, res: Response) {
    const data = await authService.me(authOf(req).userId);
    sendSuccess(res, { message: 'Current user', data });
  },

  async changePassword(req: Request, res: Response) {
    const body = getValidated(req, 'body', changePasswordSchema);
    const result = await authService.changePassword(
      authOf(req).userId,
      authOf(req).sessionId,
      body,
      clientInfo(req),
    );
    respondWithSession(res, result, 'Password changed');
  },
};
