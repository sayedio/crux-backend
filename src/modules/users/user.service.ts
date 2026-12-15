import { AppError } from '@/core/errors/app-error';
import { isDuplicateKeyError } from '@/core/db/mongo-errors';
import { eventBus } from '@/core/events/event-bus';
import { hashPassword, passwordContainsEmailLocalPart } from '@/core/security/password';
import {
  ERROR_CODES,
  type CreateUserInput,
  type ListUsersQuery,
  type ResetUserPasswordInput,
  type UpdateUserInput,
  type UserDto,
} from '@/shared';
import type { Actor } from '../auth/auth.types';
import { sessionRepository } from '../auth/session.repository';
import { invalidateUserAuth } from '../auth/user-auth-cache';
import { toUserDto } from './user.mapper';
import type { UserRecord } from './user.model';
import { userRepository } from './user.repository';

const notFound = () => AppError.notFound('User not found.', ERROR_CODES.USER_NOT_FOUND);

function weakPasswordError() {
  return AppError.unprocessable('Some fields need attention.', ERROR_CODES.VALIDATION_FAILED, [
    {
      location: 'body',
      field: 'password',
      message: 'Password must not contain the email name',
      code: 'weak',
    },
  ]);
}

async function list(query: ListUsersQuery) {
  const { items, pagination } = await userRepository.list(query);
  return { items: items.map(toUserDto), pagination };
}

async function getById(id: string): Promise<UserDto> {
  const user = await userRepository.findById(id);
  if (!user) throw notFound();
  return toUserDto(user);
}

async function create(input: CreateUserInput, actor: Actor): Promise<UserDto> {
  if (passwordContainsEmailLocalPart(input.password, input.email)) throw weakPasswordError();
  let created: UserRecord;
  try {
    created = await userRepository.create({
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      role: input.role,
      createdBy: (await userRepository.findById(actor.userId))?._id ?? null,
    });
  } catch (err) {
    if (isDuplicateKeyError(err, 'email')) {
      throw AppError.conflict('Another user already uses this email.', ERROR_CODES.USER_EMAIL_TAKEN, [
        { location: 'body', field: 'email', message: 'Already in use', code: 'taken' },
      ]);
    }
    throw err;
  }
  const dto = toUserDto(created);
  await eventBus.emit('user.created', { user: dto, actor });
  return dto;
}

async function update(id: string, input: UpdateUserInput, actor: Actor): Promise<UserDto> {
  const current = await userRepository.findById(id);
  if (!current) throw notFound();

  const roleChanges = input.role !== undefined && input.role !== current.role;
  const statusChanges = input.status !== undefined && input.status !== current.status;

  if (id === actor.userId && (roleChanges || statusChanges)) {
    throw AppError.forbidden('You cannot change your own role or status.', ERROR_CODES.CANNOT_MODIFY_SELF);
  }

  const losesSuperAdmin =
    current.role === 'SUPER_ADMIN' &&
    current.status === 'ACTIVE' &&
    ((roleChanges && input.role !== 'SUPER_ADMIN') || (statusChanges && input.status === 'DISABLED'));
  if (losesSuperAdmin && (await userRepository.countActiveSuperAdmins(id)) === 0) {
    throw AppError.conflict('There must be at least one active super admin.', ERROR_CODES.LAST_SUPER_ADMIN);
  }

  const disabling = statusChanges && input.status === 'DISABLED';
  const changes: Partial<Pick<UserRecord, 'name' | 'role' | 'status'>> = {
    ...(input.name !== undefined && { name: input.name }),
    ...(input.role !== undefined && { role: input.role }),
    ...(input.status !== undefined && { status: input.status }),
  };
  const updated = await userRepository.updateById(id, changes, disabling ? { tokenVersion: 1 } : undefined);
  if (!updated) throw notFound();
  if (disabling) await sessionRepository.revokeAllForUser(id, 'USER_DISABLED');
  invalidateUserAuth(id);

  const dto = toUserDto(updated);
  await eventBus.emit('user.updated', {
    userId: id,
    before: toUserDto(current),
    after: dto,
    actor,
    reason: 'updated',
  });
  return dto;
}

/** Admin sets a temporary password: all of that user's sessions end and any lockout clears. */
async function resetPassword(id: string, input: ResetUserPasswordInput, actor: Actor): Promise<void> {
  const current = await userRepository.findById(id);
  if (!current) throw notFound();
  if (passwordContainsEmailLocalPart(input.newPassword, current.email)) {
    throw AppError.unprocessable('Some fields need attention.', ERROR_CODES.VALIDATION_FAILED, [
      {
        location: 'body',
        field: 'newPassword',
        message: 'Password must not contain the email name',
        code: 'weak',
      },
    ]);
  }
  const updated = await userRepository.setPassword(id, await hashPassword(input.newPassword));
  if (!updated) throw notFound();
  await sessionRepository.revokeAllForUser(id, 'ADMIN');
  invalidateUserAuth(id);
  await eventBus.emit('user.updated', {
    userId: id,
    before: toUserDto(current),
    after: toUserDto(updated),
    actor,
    reason: 'password_reset',
  });
}

export const userService = { list, getById, create, update, resetPassword };
