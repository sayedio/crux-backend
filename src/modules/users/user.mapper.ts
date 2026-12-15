import type { Types } from 'mongoose';
import type { UserDto, UserRef } from '@/shared';
import type { UserRecord } from './user.model';

export const toUserDto = (u: UserRecord): UserDto => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  role: u.role,
  status: u.status,
  lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
  createdAt: u.createdAt.toISOString(),
});

/** Looks up a user reference from a pre-fetched map (see `userRepository.findRefs`). */
export const toUserRef = (
  id: Types.ObjectId | null | undefined,
  refs: Map<string, UserRef>,
): UserRef | null => (id ? (refs.get(String(id)) ?? null) : null);
