import { LRUCache } from 'lru-cache';
import { AUTH } from '@/config/constants';
import type { Role, UserStatus } from '@/shared';
import { userRepository } from '../users/user.repository';

export interface UserAuthEntry {
  role: Role;
  status: UserStatus;
  tokenVersion: number;
}

/**
 * Short-lived (30 s) in-process copy of the fields `authenticate` needs, so the DB is not hit on every
 * request. Role/status changes apply within the TTL; local changes invalidate immediately.
 * Missing users are cached too (as `null`) to stop token-spray from hammering the DB.
 */
const cache = new LRUCache<string, { entry: UserAuthEntry | null }>({
  max: 2000,
  ttl: AUTH.USER_CACHE_TTL_MS,
});

export async function getUserAuthState(userId: string): Promise<UserAuthEntry | null> {
  const hit = cache.get(userId);
  if (hit) return hit.entry;
  const user = await userRepository.findAuthState(userId);
  const entry: UserAuthEntry | null = user
    ? { role: user.role, status: user.status, tokenVersion: user.tokenVersion }
    : null;
  cache.set(userId, { entry });
  return entry;
}

export const invalidateUserAuth = (userId: string): void => {
  cache.delete(userId);
};

export const clearUserAuthCache = (): void => cache.clear();
