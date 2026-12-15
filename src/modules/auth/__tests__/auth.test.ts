import type { Express } from 'express';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sha256 } from '@/core/security/tokens';
import {
  Client,
  clearDatabase,
  createUser,
  loginAs,
  request,
  startTestApp,
  stopTestApp,
  TEST_PASSWORD,
} from '../../../../test/helpers';
import { SessionModel } from '../session.model';
import { UserModel } from '../../users/user.model';

let app: Express;
beforeAll(async () => {
  app = await startTestApp();
});
afterAll(stopTestApp);
beforeEach(clearDatabase);

const url = (p: string) => `/api/v1/auth${p}`;

describe('login', () => {
  it('signs in, sets the three cookies and returns user + permissions', async () => {
    const user = await createUser({ role: 'ADMIN' });
    const client = new Client(app);
    const res = await client.login(user.email, user.password);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: user.email, role: 'ADMIN' });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.permissions).toContain('doctor:create');
    expect(res.body.data.permissions).not.toContain('user:manage');
    expect([...client.cookies.keys()].sort()).toEqual(['dt_at', 'dt_csrf', 'dt_rt']);
    const setCookie = (res.headers['set-cookie'] as unknown as string[]).join('\n');
    expect(setCookie).toMatch(/dt_at=[^;]+;.*HttpOnly/);
    expect(setCookie).toMatch(/dt_rt=[^;]+; Max-Age=\d+; Path=\/api\/v1\/auth;.*HttpOnly;.*SameSite=Strict/);
    expect(setCookie).not.toMatch(/dt_csrf=[^;]+;.*HttpOnly/);
  });

  it('wrong password and unknown email return the SAME 401 message', async () => {
    const user = await createUser();
    const c1 = new Client(app);
    const wrong = await c1.login(user.email, 'wrong-password-123');
    const c2 = new Client(app);
    const unknown = await c2.login('nobody@example.com', 'wrong-password-123');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('requires a CSRF token (403 CSRF_INVALID) and validates the body (422)', async () => {
    const noCsrf = await request(app).post(url('/login')).send({ email: 'a@b.co', password: 'x' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');
    const client = new Client(app);
    await client.get(url('/csrf'));
    const bad = await client.post(url('/login'), { email: 'not-an-email', password: '' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.details.map((d: { field: string }) => d.field)).toEqual(
      expect.arrayContaining(['email', 'password']),
    );
  });

  it('rejects disabled users', async () => {
    const user = await createUser({ status: 'DISABLED' });
    const res = await new Client(app).login(user.email, user.password);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_USER_DISABLED');
  });

  it('locks the account after 10 failed attempts (429 + Retry-After), even with the right password', async () => {
    const user = await createUser();
    const client = new Client(app);
    for (let i = 0; i < 10; i++) {
      const r = await client.login(user.email, 'wrong-password-123');
      expect(r.status).toBe(401);
    }
    const locked = await client.login(user.email, user.password);
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('AUTH_ACCOUNT_LOCKED');
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('rememberMe extends the refresh session lifetime', async () => {
    const user = await createUser();
    const short = new Client(app);
    await short.login(user.email, user.password, false);
    const long = new Client(app);
    await long.login(user.email, user.password, true);
    const sessions = await SessionModel.find({}).sort({ createdAt: 1 }).lean();
    const days = (s: { expiresAt: Date; createdAt: Date }) =>
      Math.round((s.expiresAt.getTime() - s.createdAt.getTime()) / 86_400_000);
    expect(days(sessions[0]!)).toBe(7);
    expect(days(sessions[1]!)).toBe(30);
  });

  it('stores only the SHA-256 of the refresh token', async () => {
    const user = await createUser();
    const client = new Client(app);
    await client.login(user.email, user.password);
    const raw = client.cookies.get('dt_rt')!;
    const session = await SessionModel.findOne({}).lean();
    expect(session?.tokenHash).toBe(sha256(raw));
    expect(JSON.stringify(session)).not.toContain(raw);
  });
});

describe('authentication', () => {
  it('GET /auth/me works with the cookie and with a Bearer token', async () => {
    const { client } = await loginAs(app, 'VIEWER');
    const me = await client.get(url('/me'));
    expect(me.status).toBe(200);
    expect(me.body.data.user.role).toBe('VIEWER');
    const bearer = await request(app)
      .get(url('/me'))
      .set('Authorization', `Bearer ${client.cookies.get('dt_at')}`);
    expect(bearer.status).toBe(200);
  });

  it('401 AUTH_REQUIRED without credentials, AUTH_TOKEN_INVALID with garbage', async () => {
    const none = await request(app).get(url('/me'));
    expect(none.status).toBe(401);
    expect(none.body.error.code).toBe('AUTH_REQUIRED');
    const bad = await request(app).get(url('/me')).set('Authorization', 'Bearer not.a.jwt');
    expect(bad.body.error.code).toBe('AUTH_TOKEN_INVALID');
  });

  it('401 AUTH_TOKEN_EXPIRED for an expired access token', async () => {
    const user = await createUser();
    const key = new TextEncoder().encode(process.env['JWT_ACCESS_SECRET']);
    const expired = await new SignJWT({ role: user.role, tv: 0, sid: 'x' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(user._id))
      .setIssuer('doctor-tracker-api')
      .setAudience('doctor-tracker-web')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 1800)
      .sign(key);
    const res = await request(app).get(url('/me')).set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_TOKEN_EXPIRED');
  });

  it('a token signed with another secret is rejected', async () => {
    const user = await createUser();
    const forged = await new SignJWT({ role: 'SUPER_ADMIN', tv: 0, sid: 'x' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(user._id))
      .setIssuer('doctor-tracker-api')
      .setAudience('doctor-tracker-web')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('another-secret-another-secret-123456789'));
    const res = await request(app).get(url('/me')).set('Authorization', `Bearer ${forged}`);
    expect(res.body.error.code).toBe('AUTH_TOKEN_INVALID');
  });

  it('a user disabled after login loses access (after the 30 s cache is cleared)', async () => {
    const { client, user } = await loginAs(app, 'ADMIN');
    await UserModel.updateOne({ _id: user._id }, { status: 'DISABLED' });
    const { clearUserAuthCache } = await import('../user-auth-cache');
    clearUserAuthCache();
    const res = await client.get(url('/me'));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_USER_DISABLED');
  });
});

describe('refresh rotation', () => {
  it('rotates the refresh token and the new one works', async () => {
    const { client } = await loginAs(app, 'ADMIN');
    const before = client.cookies.get('dt_rt');
    const res = await client.post(url('/refresh'));
    expect(res.status).toBe(200);
    expect(client.cookies.get('dt_rt')).not.toBe(before);
    expect((await client.get(url('/me'))).status).toBe(200);
    expect(await SessionModel.countDocuments({ revokedReason: 'ROTATED' })).toBe(1);
  });

  it('keeps the original absolute expiry and family across rotations', async () => {
    const { client } = await loginAs(app, 'ADMIN');
    await client.post(url('/refresh'));
    const sessions = await SessionModel.find({}).sort({ createdAt: 1 }).lean();
    expect(sessions).toHaveLength(2);
    expect(sessions[1]!.familyId).toBe(sessions[0]!.familyId);
    expect(sessions[1]!.expiresAt.getTime()).toBe(sessions[0]!.expiresAt.getTime());
  });

  it('replaying a rotated token within 15 s → 409 AUTH_REFRESH_RACE (family stays alive)', async () => {
    const { client } = await loginAs(app, 'ADMIN');
    const old = client.cookies.get('dt_rt')!;
    await client.post(url('/refresh'));
    const attacker = new Client(app);
    attacker.cookies.set('dt_rt', old);
    attacker.cookies.set('dt_csrf', client.cookies.get('dt_csrf')!);
    const res = await attacker.post(url('/refresh'));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('AUTH_REFRESH_RACE');
    expect((await client.get(url('/me'))).status).toBe(200);
    expect(await SessionModel.countDocuments({ revokedReason: 'REUSE_DETECTED' })).toBe(0);
  });

  it('replaying a rotated token LATER → 401 AUTH_REFRESH_REUSED and the whole family is revoked', async () => {
    const { client } = await loginAs(app, 'ADMIN');
    const old = client.cookies.get('dt_rt')!;
    await client.post(url('/refresh'));
    // Pretend the rotation happened a minute ago.
    await SessionModel.updateOne({ revokedReason: 'ROTATED' }, { revokedAt: new Date(Date.now() - 60_000) });
    const attacker = new Client(app);
    attacker.cookies.set('dt_rt', old);
    attacker.cookies.set('dt_csrf', client.cookies.get('dt_csrf')!);
    const res = await attacker.post(url('/refresh'));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_REFRESH_REUSED');
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(0);
    // The legitimate holder of the newest token is cut off too.
    const legit = await client.post(url('/refresh'));
    expect(legit.status).toBe(401);
  });

  it('missing or unknown refresh token → 401 AUTH_REFRESH_INVALID', async () => {
    const client = new Client(app);
    await client.get(url('/csrf'));
    expect((await client.post(url('/refresh'))).body.error.code).toBe('AUTH_REFRESH_INVALID');
    // A failed refresh clears all auth cookies; the login page fetches a fresh CSRF token again.
    await client.get(url('/csrf'));
    client.cookies.set('dt_rt', 'x'.repeat(43));
    expect((await client.post(url('/refresh'))).body.error.code).toBe('AUTH_REFRESH_INVALID');
  });

  it('parallel refreshes: exactly one wins, the others get 409 or a valid rotation', async () => {
    const { client } = await loginAs(app, 'ADMIN');
    const results = await Promise.all([client.post(url('/refresh')), client.post(url('/refresh'))]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
  });
});

describe('logout', () => {
  it('revokes the session and clears cookies; refresh no longer works; idempotent', async () => {
    const { client } = await loginAs(app, 'ADMIN');
    const refreshToken = client.cookies.get('dt_rt')!;
    const res = await client.post(url('/logout'));
    expect(res.status).toBe(200);
    expect(client.cookies.has('dt_at')).toBe(false);
    expect(await SessionModel.countDocuments({ revokedReason: 'LOGOUT' })).toBe(1);
    const again = new Client(app);
    again.cookies.set('dt_rt', refreshToken);
    await again.get(url('/csrf'));
    expect((await again.post(url('/refresh'))).status).toBe(401);
    await again.get(url('/csrf'));
    expect((await again.post(url('/logout'))).status).toBe(200);
  });

  it('logout-all invalidates existing access tokens everywhere', async () => {
    const { client, user } = await loginAs(app, 'ADMIN');
    const other = new Client(app);
    await other.login(user.email, user.password);
    const otherAccess = other.cookies.get('dt_at')!;
    expect((await client.post(url('/logout-all'))).status).toBe(200);
    const res = await request(app).get(url('/me')).set('Authorization', `Bearer ${otherAccess}`);
    expect(res.status).toBe(401);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(0);
  });
});

describe('change password', () => {
  it('changes the password, revokes other sessions, keeps the current one working', async () => {
    const { client, user } = await loginAs(app, 'ADMIN');
    const other = new Client(app);
    await other.login(user.email, user.password);
    const res = await client.patch(url('/me/password'), {
      currentPassword: TEST_PASSWORD,
      newPassword: 'A-Brand-New-Passphrase-77',
    });
    expect(res.status).toBe(200);
    expect((await client.get(url('/me'))).status).toBe(200);
    expect((await other.get(url('/me'))).status).toBe(401);
    expect((await other.post(url('/refresh'))).status).toBe(401);
    const relogin = new Client(app);
    expect((await relogin.login(user.email, TEST_PASSWORD)).status).toBe(401);
    expect((await relogin.login(user.email, 'A-Brand-New-Passphrase-77')).status).toBe(200);
  });

  it('wrong current password → 401; weak or same new password → 422', async () => {
    const { client, user } = await loginAs(app, 'ADMIN');
    const wrong = await client.patch(url('/me/password'), {
      currentPassword: 'nope-nope-nope-1',
      newPassword: 'Another-Good-Pass-1',
    });
    expect(wrong.status).toBe(401);
    const weak = await client.patch(url('/me/password'), {
      currentPassword: TEST_PASSWORD,
      newPassword: 'short1',
    });
    expect(weak.status).toBe(422);
    const same = await client.patch(url('/me/password'), {
      currentPassword: TEST_PASSWORD,
      newPassword: TEST_PASSWORD,
    });
    expect(same.status).toBe(422);
    const local = user.email.split('@')[0]!;
    const withEmail = await client.patch(url('/me/password'), {
      currentPassword: TEST_PASSWORD,
      newPassword: `${local}-1234567`,
    });
    expect(withEmail.status).toBe(422);
    expect(withEmail.body.error.details[0].field).toBe('newPassword');
  });
});

describe('CSRF', () => {
  it('mutations without a matching X-CSRF-Token are rejected, GETs are not affected', async () => {
    const { client } = await loginAs(app, 'ADMIN');
    const missing = await client.call('post', url('/logout-all'), { body: {}, csrf: false });
    expect(missing.status).toBe(403);
    expect(missing.body.error.code).toBe('CSRF_INVALID');
    const mismatch = await client.call('post', url('/logout-all'), {
      body: {},
      headers: { 'X-CSRF-Token': 'x'.repeat(43) },
      csrf: false,
    });
    expect(mismatch.status).toBe(403);
    expect((await client.get(url('/me'))).status).toBe(200);
  });

  it('GET /auth/csrf re-uses an existing token', async () => {
    const client = new Client(app);
    const a = await client.get(url('/csrf'));
    const b = await client.get(url('/csrf'));
    expect(a.body.data.csrfToken).toBe(b.body.data.csrfToken);
  });
});
