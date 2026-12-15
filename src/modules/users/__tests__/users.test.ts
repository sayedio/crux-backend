import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  Client,
  clearDatabase,
  createUser,
  loginAs,
  request,
  startTestApp,
  stopTestApp,
} from '../../../../test/helpers';
import { SessionModel } from '../../auth/session.model';
import { userService } from '../user.service';

let app: Express;
beforeAll(async () => {
  app = await startTestApp();
});
afterAll(stopTestApp);
beforeEach(clearDatabase);

const url = (p = '') => `/api/v1/users${p}`;
const newUser = (over: Record<string, unknown> = {}) => ({
  name: 'New Person',
  email: 'new.person@example.com',
  password: 'Sturdy-Passphrase-42',
  role: 'VIEWER',
  ...over,
});

describe('access control', () => {
  it('requires authentication', async () => {
    expect((await request(app).get(url())).status).toBe(401);
  });
  it('ADMIN and VIEWER get 403 on every users route', async () => {
    for (const role of ['ADMIN', 'VIEWER'] as const) {
      const { client, user } = await loginAs(app, role);
      expect((await client.get(url())).status).toBe(403);
      expect((await client.post(url(), newUser())).status).toBe(403);
      expect((await client.get(url(`/${user._id}`))).status).toBe(403);
      expect((await client.patch(url(`/${user._id}`), { name: 'Hacker' })).status).toBe(403);
      expect(
        (await client.post(url(`/${user._id}/password`), { newPassword: 'Another-Passphrase-1' })).status,
      ).toBe(403);
    }
  });
});

describe('super admin management', () => {
  it('creates a user (201 + Location), never exposing the hash; the user can sign in', async () => {
    const { client } = await loginAs(app, 'SUPER_ADMIN');
    const res = await client.post(url(), newUser());
    expect(res.status).toBe(201);
    expect(res.headers['location']).toBe(`/api/v1/users/${res.body.data.id}`);
    expect(res.body.data).toMatchObject({
      email: 'new.person@example.com',
      role: 'VIEWER',
      status: 'ACTIVE',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);
    const login = await new Client(app).login('new.person@example.com', 'Sturdy-Passphrase-42');
    expect(login.status).toBe(200);
  });

  it('duplicate email → 409 USER_EMAIL_TAKEN; invalid body → 422; unknown key → 422', async () => {
    const { client } = await loginAs(app, 'SUPER_ADMIN');
    await client.post(url(), newUser());
    const dup = await client.post(url(), newUser({ email: 'NEW.person@example.com' }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('USER_EMAIL_TAKEN');
    expect((await client.post(url(), newUser({ role: 'GOD' }))).status).toBe(422);
    expect((await client.post(url(), newUser({ email: 'a@b.co', status: 'DISABLED' }))).status).toBe(422);
    const weak = await client.post(url(), newUser({ email: 'ab1@example.com', password: 'ab1-ab1-ab1-ab1' }));
    expect(weak.status).toBe(422);
  });

  it('lists with search, role/status filters and pagination meta', async () => {
    const { client } = await loginAs(app, 'SUPER_ADMIN');
    for (let i = 0; i < 5; i++)
      await createUser({ role: 'VIEWER', name: `Viewer ${i}`, email: `v${i}@example.com` });
    await createUser({ role: 'ADMIN', name: 'Alice Admin', email: 'alice@example.com', status: 'DISABLED' });
    const all = await client.get(url('?perPage=3&page=2'));
    expect(all.status).toBe(200);
    expect(all.body.meta.pagination).toMatchObject({
      page: 2,
      perPage: 3,
      total: 7,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });
    expect(all.body.data).toHaveLength(3);
    const search = await client.get(url('?q=alice'));
    expect(search.body.data.map((u: { name: string }) => u.name)).toEqual(['Alice Admin']);
    const filtered = await client.get(url('?role=VIEWER&status=ACTIVE'));
    expect(filtered.body.meta.pagination.total).toBe(5);
    expect((await client.get(url('?perPage=500'))).status).toBe(422);
  });

  it('gets one user; unknown id → 404; malformed id → 422', async () => {
    const { client } = await loginAs(app, 'SUPER_ADMIN');
    const other = await createUser({ role: 'VIEWER' });
    expect((await client.get(url(`/${other._id}`))).body.data.email).toBe(other.email);
    expect((await client.get(url('/aaaaaaaaaaaaaaaaaaaaaaaa'))).body.error.code).toBe('USER_NOT_FOUND');
    expect((await client.get(url('/not-an-id'))).status).toBe(422);
  });

  it('updates name/role/status; disabling revokes sessions and blocks the user immediately', async () => {
    const { client } = await loginAs(app, 'SUPER_ADMIN');
    const { client: victim, user } = await loginAs(app, 'ADMIN');
    const renamed = await client.patch(url(`/${user._id}`), { name: 'Renamed' });
    expect(renamed.body.data.name).toBe('Renamed');
    const disabled = await client.patch(url(`/${user._id}`), { status: 'DISABLED' });
    expect(disabled.status).toBe(200);
    expect((await victim.get('/api/v1/auth/me')).status).toBe(401);
    expect(await SessionModel.countDocuments({ userId: user._id, revokedReason: 'USER_DISABLED' })).toBe(1);
    expect((await new Client(app).login(user.email, user.password)).body.error.code).toBe(
      'AUTH_USER_DISABLED',
    );
  });

  it('role change applies to the next request', async () => {
    const { client } = await loginAs(app, 'SUPER_ADMIN');
    const { client: admin, user } = await loginAs(app, 'ADMIN');
    expect((await admin.get('/api/v1/auth/me')).body.data.user.role).toBe('ADMIN');
    await client.patch(url(`/${user._id}`), { role: 'VIEWER' });
    const me = await admin.get('/api/v1/auth/me');
    expect(me.body.data.user.role).toBe('VIEWER');
    expect(me.body.data.permissions).not.toContain('doctor:create');
  });

  it('cannot change own role or status (403 CANNOT_MODIFY_SELF) but can rename self', async () => {
    const { client, user } = await loginAs(app, 'SUPER_ADMIN');
    await createUser({ role: 'SUPER_ADMIN' }); // a second super admin exists
    const demote = await client.patch(url(`/${user._id}`), { role: 'ADMIN' });
    expect(demote.status).toBe(403);
    expect(demote.body.error.code).toBe('CANNOT_MODIFY_SELF');
    expect((await client.patch(url(`/${user._id}`), { status: 'DISABLED' })).status).toBe(403);
    expect((await client.patch(url(`/${user._id}`), { name: 'Me Renamed' })).status).toBe(200);
  });

  it('guards the last active super admin (409 LAST_SUPER_ADMIN) at the service level', async () => {
    // Through the API the actor is always another active super admin, so exercise the rule directly
    // (e.g. a stale-cached actor racing with another change).
    const target = await createUser({ role: 'SUPER_ADMIN' });
    const actor = {
      userId: 'a'.repeat(24),
      role: 'SUPER_ADMIN' as const,
      requestId: 'r',
      ip: '',
      userAgent: '',
    };
    await expect(userService.update(String(target._id), { status: 'DISABLED' }, actor)).rejects.toMatchObject(
      {
        code: 'LAST_SUPER_ADMIN',
        statusCode: 409,
      },
    );
    await expect(userService.update(String(target._id), { role: 'ADMIN' }, actor)).rejects.toMatchObject({
      code: 'LAST_SUPER_ADMIN',
    });
    // With a second active super admin the same change is allowed.
    await createUser({ role: 'SUPER_ADMIN' });
    await expect(userService.update(String(target._id), { role: 'ADMIN' }, actor)).resolves.toMatchObject({
      role: 'ADMIN',
    });
  });

  it('admin password reset sets a new password and signs the user out everywhere', async () => {
    const { client } = await loginAs(app, 'SUPER_ADMIN');
    const { client: victim, user } = await loginAs(app, 'VIEWER');
    const res = await client.post(url(`/${user._id}/password`), { newPassword: 'Temporary-Passphrase-55' });
    expect(res.status).toBe(200);
    expect((await victim.get('/api/v1/auth/me')).status).toBe(401);
    expect((await new Client(app).login(user.email, user.password)).status).toBe(401);
    expect((await new Client(app).login(user.email, 'Temporary-Passphrase-55')).status).toBe(200);
    expect(
      (
        await client.post(url('/aaaaaaaaaaaaaaaaaaaaaaaa/password'), {
          newPassword: 'Temporary-Passphrase-55',
        })
      ).status,
    ).toBe(404);
  });
});
