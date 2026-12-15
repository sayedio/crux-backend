import { randomUUID } from 'node:crypto';
import { AUTH } from '@/config/constants';
import { env } from '@/config/env';
import { AppError } from '@/core/errors/app-error';
import { eventBus } from '@/core/events/event-bus';
import {
  hashPassword,
  needsRehash,
  passwordContainsEmailLocalPart,
  verifyAgainstDummy,
  verifyPassword,
} from '@/core/security/password';
import { generateOpaqueToken, sha256, signAccessToken } from '@/core/security/tokens';
import { issueCsrfToken } from '@/core/security/csrf';
import {
  ERROR_CODES,
  ROLE_PERMISSIONS,
  type AuthSessionDto,
  type ChangePasswordInput,
  type LoginInput,
} from '@/shared';
import type { UserRecord } from '../users/user.model';
import { toUserDto } from '../users/user.mapper';
import { userRepository } from '../users/user.repository';
import type { SessionRecord } from './session.model';
import { sessionRepository } from './session.repository';
import { invalidateUserAuth } from './user-auth-cache';

export interface ClientInfo {
  ip: string;
  userAgent: string;
  requestId: string;
}

export interface IssuedTokens {
  accessToken: string;
  accessMaxAgeSec: number;
  refreshToken: string;
  refreshMaxAgeSec: number;
  csrfToken: string;
}

export interface AuthResult {
  session: AuthSessionDto;
  tokens: IssuedTokens;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const toSessionDto = (user: UserRecord): AuthSessionDto => ({
  user: toUserDto(user),
  permissions: [...ROLE_PERMISSIONS[user.role]],
});

const invalidCredentials = () =>
  AppError.unauthorized("That email and password don't match.", ERROR_CODES.AUTH_INVALID_CREDENTIALS);

const refreshInvalid = () =>
  AppError.unauthorized('Your session has expired. Sign in again.', ERROR_CODES.AUTH_REFRESH_INVALID, {
    clearAuthCookies: true,
  });

async function issueSession(
  user: UserRecord,
  client: ClientInfo,
  options: { rememberMe: boolean; familyId?: string; expiresAt?: Date },
): Promise<{ session: SessionRecord; tokens: IssuedTokens }> {
  const refreshToken = generateOpaqueToken();
  const ttlDays = options.rememberMe ? env.REFRESH_TOKEN_REMEMBER_TTL_DAYS : env.REFRESH_TOKEN_TTL_DAYS;
  const expiresAt = options.expiresAt ?? new Date(Date.now() + ttlDays * DAY_MS);
  const session = await sessionRepository.create({
    userId: user._id,
    tokenHash: sha256(refreshToken),
    familyId: options.familyId ?? randomUUID(),
    userAgent: client.userAgent,
    ip: client.ip,
    rememberMe: options.rememberMe,
    expiresAt,
  });
  const accessToken = await signAccessToken({
    userId: String(user._id),
    role: user.role,
    tokenVersion: user.tokenVersion,
    sessionId: String(session._id),
  });
  return {
    session,
    tokens: {
      accessToken,
      accessMaxAgeSec: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshToken,
      refreshMaxAgeSec: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
      csrfToken: issueCsrfToken(),
    },
  };
}

async function login(input: LoginInput, client: ClientInfo): Promise<AuthResult> {
  const user = await userRepository.findByEmailWithHash(input.email);

  if (!user?.passwordHash) {
    await verifyAgainstDummy(input.password); // equalize timing with the "known email" path
    await eventBus.emit('auth.login_failed', {
      email: input.email,
      userId: null,
      ...client,
      reason: 'unknown_email',
    });
    throw invalidCredentials();
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const retryAfter = (user.lockedUntil.getTime() - Date.now()) / 1000;
    throw AppError.tooManyRequests(
      `This account is temporarily locked. Try again in ${Math.ceil(retryAfter / 60)} minutes.`,
      retryAfter,
      ERROR_CODES.AUTH_ACCOUNT_LOCKED,
    );
  }

  const passwordOk = await verifyPassword(user.passwordHash, input.password);
  if (!passwordOk) {
    const failures = await userRepository.incrementFailedLogins(user._id);
    if (failures >= AUTH.MAX_FAILED_LOGINS) {
      await userRepository.lockAccount(user._id, new Date(Date.now() + AUTH.LOCK_MINUTES * 60_000));
    }
    await eventBus.emit('auth.login_failed', {
      email: input.email,
      userId: String(user._id),
      ...client,
      reason: 'wrong_password',
    });
    throw invalidCredentials();
  }

  if (user.status !== 'ACTIVE') {
    await eventBus.emit('auth.login_failed', {
      email: input.email,
      userId: String(user._id),
      ...client,
      reason: 'user_disabled',
    });
    throw AppError.unauthorized('This account has been disabled.', ERROR_CODES.AUTH_USER_DISABLED);
  }

  const rehash = needsRehash(user.passwordHash) ? await hashPassword(input.password) : undefined;
  await userRepository.markLoginSuccess(user._id, rehash ? { passwordHash: rehash } : {});
  const { tokens } = await issueSession(user, client, { rememberMe: input.rememberMe });
  await eventBus.emit('auth.login', { userId: String(user._id), ...client });
  return { session: toSessionDto({ ...user, lastLoginAt: new Date() }), tokens };
}

async function refresh(rawToken: string | undefined, client: ClientInfo): Promise<AuthResult> {
  if (!rawToken) throw refreshInvalid();

  const existing = await sessionRepository.findByTokenHash(sha256(rawToken));
  if (!existing || existing.expiresAt.getTime() <= Date.now()) throw refreshInvalid();

  // Exactly one parallel request wins the claim.
  const claimed = await sessionRepository.claimForRotation(existing._id);
  if (!claimed) {
    const current = await sessionRepository.findById(existing._id);
    if (current?.revokedReason === 'ROTATED' && current.revokedAt) {
      const ageMs = Date.now() - current.revokedAt.getTime();
      if (ageMs < AUTH.REFRESH_RACE_WINDOW_MS) {
        // Another tab rotated it a moment ago and already received fresh cookies: just retry.
        throw AppError.conflict(
          'Your session was just refreshed. Retry the request.',
          ERROR_CODES.AUTH_REFRESH_RACE,
        );
      }
      // A rotated token replayed later means it was stolen: kill the whole family.
      await sessionRepository.revokeFamily(existing.familyId, 'REUSE_DETECTED');
      await eventBus.emit('auth.token_reuse_detected', {
        userId: String(existing.userId),
        familyId: existing.familyId,
        ...client,
      });
      throw AppError.unauthorized(
        'Your session is no longer valid. Sign in again.',
        ERROR_CODES.AUTH_REFRESH_REUSED,
        { clearAuthCookies: true },
      );
    }
    throw refreshInvalid();
  }

  const user = await userRepository.findById(String(claimed.userId));
  if (!user || user.status !== 'ACTIVE') {
    await sessionRepository.revokeFamily(claimed.familyId, 'USER_DISABLED');
    throw AppError.unauthorized('This account has been disabled.', ERROR_CODES.AUTH_USER_DISABLED, {
      clearAuthCookies: true,
    });
  }

  // Same family and same absolute expiry: a rotation chain can never outlive its original lifetime.
  const { session: next, tokens } = await issueSession(user, client, {
    rememberMe: claimed.rememberMe,
    familyId: claimed.familyId,
    expiresAt: claimed.expiresAt,
  });
  await sessionRepository.setReplacedBy(claimed._id, next._id);
  return { session: toSessionDto(user), tokens };
}

async function logout(rawToken: string | undefined, client: ClientInfo): Promise<void> {
  if (!rawToken) return;
  const session = await sessionRepository.findByTokenHash(sha256(rawToken));
  if (!session) return;
  if (!session.revokedAt) {
    await sessionRepository.revokeById(session._id, 'LOGOUT');
    await eventBus.emit('auth.logout', { userId: String(session.userId), ...client });
  }
}

async function logoutAll(userId: string, client: ClientInfo): Promise<void> {
  await userRepository.bumpTokenVersion(userId);
  await sessionRepository.revokeAllForUser(userId, 'LOGOUT');
  invalidateUserAuth(userId);
  await eventBus.emit('auth.logout', { userId, ...client });
}

async function me(userId: string): Promise<AuthSessionDto> {
  const user = await userRepository.findById(userId);
  if (!user) throw AppError.unauthorized('Sign in to continue.', ERROR_CODES.AUTH_TOKEN_INVALID);
  return toSessionDto(user);
}

async function changePassword(
  userId: string,
  currentSessionId: string | undefined,
  input: ChangePasswordInput,
  client: ClientInfo,
): Promise<AuthResult> {
  const user = await userRepository.findByIdWithHash(userId);
  if (!user?.passwordHash)
    throw AppError.unauthorized('Sign in to continue.', ERROR_CODES.AUTH_TOKEN_INVALID);

  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw AppError.unauthorized('Your current password is incorrect.', ERROR_CODES.AUTH_INVALID_CREDENTIALS);
  }
  if (passwordContainsEmailLocalPart(input.newPassword, user.email)) {
    throw AppError.unprocessable('Some fields need attention.', ERROR_CODES.VALIDATION_FAILED, [
      {
        location: 'body',
        field: 'newPassword',
        message: 'Password must not contain your email name',
        code: 'weak',
      },
    ]);
  }

  const updated = await userRepository.setPassword(user._id, await hashPassword(input.newPassword));
  if (!updated) throw AppError.unauthorized('Sign in to continue.', ERROR_CODES.AUTH_TOKEN_INVALID);
  invalidateUserAuth(userId);

  // Every other session is revoked; the current one continues on a fresh rotated session.
  let familyId: string | undefined;
  let rememberMe = false;
  let expiresAt: Date | undefined;
  if (currentSessionId) {
    const current = await sessionRepository.findById(currentSessionId);
    if (current) {
      familyId = current.familyId;
      rememberMe = current.rememberMe;
      expiresAt = current.expiresAt;
    }
  }
  await sessionRepository.revokeAllForUser(userId, 'PASSWORD_CHANGED');
  const { tokens } = await issueSession(updated, client, {
    rememberMe,
    ...(familyId && { familyId }),
    ...(expiresAt && { expiresAt }),
  });
  await eventBus.emit('user.updated', {
    userId,
    before: null,
    after: toUserDto(updated),
    actor: { userId, role: updated.role, ...client },
    reason: 'password_changed',
  });
  return { session: toSessionDto(updated), tokens };
}

export const authService = { login, refresh, logout, logoutAll, me, changePassword };
