import { z } from 'zod';
import { ROLES, USER_SORTS, USER_STATUSES } from '../enums';
import { passwordSchema } from './auth.schema';
import { csv, email, objectId, page, perPage, searchQ } from './common.schema';

const userName = z.string().trim().min(2, { error: 'Enter at least 2 characters' }).max(80);

export const createUserSchema = z.strictObject({
  name: userName,
  email,
  password: passwordSchema,
  role: z.enum(ROLES),
});
export type CreateUserInput = z.output<typeof createUserSchema>;

export const updateUserSchema = z
  .strictObject({
    name: userName,
    role: z.enum(ROLES),
    status: z.enum(USER_STATUSES),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: 'Change at least one field' });
export type UpdateUserInput = z.output<typeof updateUserSchema>;

export const resetUserPasswordSchema = z.strictObject({ newPassword: passwordSchema });
export type ResetUserPasswordInput = z.output<typeof resetUserPasswordSchema>;

export const userIdParams = z.object({ userId: objectId });

export const listUsersQuerySchema = z.object({
  q: searchQ,
  role: csv(ROLES),
  status: csv(USER_STATUSES),
  sort: z.enum(USER_SORTS).default('-createdAt'),
  page,
  perPage,
});
export type ListUsersQuery = z.output<typeof listUsersQuerySchema>;
