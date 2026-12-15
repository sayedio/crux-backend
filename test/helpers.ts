import type { Express } from 'express';
import mongoose from 'mongoose';
import request, { type Response } from 'supertest';
import { createApp, type CreateAppOptions } from '@/app';
import { allModels } from '@/core/db/models';
import { connectDb, disconnectDb } from '@/core/db/connection';
import { cache } from '@/core/cache';
import { hashPassword } from '@/core/security/password';
import { clearUserAuthCache } from '@/modules/auth/user-auth-cache';
import { UserModel, type UserRecord } from '@/modules/users/user.model';
import type { Role } from '@/shared';

export async function startTestApp(options: CreateAppOptions = {}): Promise<Express> {
  const app = createApp(options);
  await connectDb();
  // Unique/partial indexes must exist for the conflict tests.
  await Promise.all(allModels().map((m) => m.createIndexes()));
  return app;
}

export async function stopTestApp(): Promise<void> {
  await mongoose.connection.dropDatabase().catch(() => undefined);
  await disconnectDb();
}

/** Removes all documents from every collection (indexes stay) and resets in-process caches. */
export async function clearDatabase(): Promise<void> {
  const collections = await mongoose.connection.listCollections();
  await Promise.all(collections.map((c) => mongoose.connection.collection(c.name).deleteMany({})));
  cache.clear();
  clearUserAuthCache();
}

export const TEST_PASSWORD = 'Correct-Horse-9-Battery';
let passwordHash: Promise<string> | undefined;

export async function createUser(
  overrides: Partial<Pick<UserRecord, 'name' | 'email' | 'role' | 'status'>> & { password?: string } = {},
): Promise<UserRecord & { password: string }> {
  const password = overrides.password ?? TEST_PASSWORD;
  passwordHash ??= hashPassword(TEST_PASSWORD);
  const hash = password === TEST_PASSWORD ? await passwordHash : await hashPassword(password);
  const role: Role = overrides.role ?? 'ADMIN';
  const doc = await UserModel.create({
    name: overrides.name ?? `Test ${role}`,
    email: overrides.email ?? `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@example.com`,
    passwordHash: hash,
    role,
    status: overrides.status ?? 'ACTIVE',
  });
  return { ...(doc.toObject() as UserRecord), password };
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * Minimal cookie-jar client around supertest: keeps cookies between calls and echoes the CSRF cookie
 * into the X-CSRF-Token header like the real frontend does.
 */
export class Client {
  readonly cookies = new Map<string, string>();
  constructor(private readonly app: Express) {}

  private absorb(res: Response): void {
    const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
    for (const line of raw ?? []) {
      const [pair = ''] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async call(
    method: Method,
    url: string,
    options: { body?: unknown; headers?: Record<string, string>; csrf?: boolean } = {},
  ): Promise<Response> {
    let req = request(this.app)[method](url);
    const cookie = this.cookieHeader();
    if (cookie) req = req.set('Cookie', cookie);
    const csrf = this.cookies.get('dt_csrf');
    if (csrf && options.csrf !== false) req = req.set('X-CSRF-Token', csrf);
    for (const [k, v] of Object.entries(options.headers ?? {})) req = req.set(k, v);
    const res = await (options.body !== undefined ? req.send(options.body as object) : req);
    this.absorb(res);
    return res;
  }

  get = (url: string, headers?: Record<string, string>) => this.call('get', url, headers ? { headers } : {});
  post = (url: string, body?: unknown) => this.call('post', url, { body: body ?? {} });
  put = (url: string, body?: unknown) => this.call('put', url, body === undefined ? {} : { body });
  patch = (url: string, body?: unknown) => this.call('patch', url, { body: body ?? {} });
  delete = (url: string) => this.call('delete', url);

  async login(email: string, password: string, rememberMe = false): Promise<Response> {
    await this.call('get', '/api/v1/auth/csrf');
    return this.post('/api/v1/auth/login', { email, password, rememberMe });
  }
}

/** Creates a user of the given role and returns a signed-in client. */
export async function loginAs(
  app: Express,
  role: Role,
  overrides: Parameters<typeof createUser>[0] = {},
): Promise<{ client: Client; user: UserRecord & { password: string } }> {
  const user = await createUser({ ...overrides, role });
  const client = new Client(app);
  const res = await client.login(user.email, user.password);
  if (res.status !== 200)
    throw new Error(`login failed in test helper: ${res.status} ${JSON.stringify(res.body)}`);
  return { client, user };
}

export { request };
