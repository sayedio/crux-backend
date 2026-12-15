import { createHash, randomBytes } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';
import { env } from '@/config/env';
import type { Role } from '@/shared';

const key = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export interface AccessTokenClaims {
  userId: string;
  role: Role;
  tokenVersion: number;
  sessionId: string;
}

export async function signAccessToken(claims: AccessTokenClaims): Promise<string> {
  return new SignJWT({ role: claims.role, tv: claims.tokenVersion, sid: claims.sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.userId)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(key);
}

export type VerifyResult =
  | { ok: true; userId: string; tokenVersion: number; sessionId: string | undefined }
  | { ok: false; reason: 'expired' | 'invalid' };

export async function verifyAccessToken(token: string): Promise<VerifyResult> {
  try {
    const { payload } = await jwtVerify(token, key, {
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      algorithms: ['HS256'],
    });
    const tv = payload['tv'];
    const sid = payload['sid'];
    if (typeof payload.sub !== 'string' || typeof tv !== 'number') return { ok: false, reason: 'invalid' };
    return {
      ok: true,
      userId: payload.sub,
      tokenVersion: tv,
      sessionId: typeof sid === 'string' ? sid : undefined,
    };
  } catch (err) {
    return { ok: false, reason: err instanceof errors.JWTExpired ? 'expired' : 'invalid' };
  }
}

/** 32 random bytes, base64url. Used for refresh tokens and CSRF tokens. */
export const generateOpaqueToken = (): string => randomBytes(32).toString('base64url');

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
