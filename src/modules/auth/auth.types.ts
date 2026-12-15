import type { Permission, Role } from '@/shared';

/** Set on `req.auth` by the `authenticate` middleware. */
export interface AuthContext {
  userId: string;
  role: Role;
  permissions: readonly Permission[];
  sessionId: string | undefined;
}

/** Who is performing an action (passed from controllers into services and events). */
export interface Actor {
  userId: string;
  role: Role;
  requestId: string;
  ip: string;
  userAgent: string;
}
