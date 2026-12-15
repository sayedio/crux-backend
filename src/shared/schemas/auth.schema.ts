import { z } from 'zod';
import { email } from './common.schema';

/** 12–128 chars, at least one letter and one digit. (Email-local-part check happens in the service.) */
export const passwordSchema = z
  .string()
  .min(12, { error: 'Use at least 12 characters' })
  .max(128, { error: 'Use at most 128 characters' })
  .refine((v) => /[A-Za-z]/.test(v), { error: 'Include at least one letter' })
  .refine((v) => /\d/.test(v), { error: 'Include at least one number' });

export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1, { error: 'Enter your password' }).max(128),
  rememberMe: z.boolean().default(false),
});
export type LoginInput = z.output<typeof loginSchema>;

export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1, { error: 'Enter your current password' }).max(128),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    error: 'New password must be different from the current one',
    path: ['newPassword'],
  });
export type ChangePasswordInput = z.output<typeof changePasswordSchema>;
