import type { Request, Response } from 'express';
import { actorFrom } from '@/core/http/actor';
import { sendCreated, sendPaginated, sendSuccess } from '@/core/http/response';
import { getValidated } from '@/core/http/validated';
import {
  createUserSchema,
  listUsersQuerySchema,
  resetUserPasswordSchema,
  updateUserSchema,
  userIdParams,
} from '@/shared';
import { userService } from './user.service';

export const userController = {
  async list(req: Request, res: Response) {
    const query = getValidated(req, 'query', listUsersQuerySchema);
    const { items, pagination } = await userService.list(query);
    sendPaginated(res, { message: 'Users retrieved', items, pagination });
  },

  async getById(req: Request, res: Response) {
    const { userId } = getValidated(req, 'params', userIdParams);
    sendSuccess(res, { message: 'User retrieved', data: await userService.getById(userId) });
  },

  async create(req: Request, res: Response) {
    const body = getValidated(req, 'body', createUserSchema);
    const user = await userService.create(body, actorFrom(req));
    sendCreated(res, { message: 'User created', data: user, location: `/api/v1/users/${user.id}` });
  },

  async update(req: Request, res: Response) {
    const { userId } = getValidated(req, 'params', userIdParams);
    const body = getValidated(req, 'body', updateUserSchema);
    sendSuccess(res, {
      message: 'User updated',
      data: await userService.update(userId, body, actorFrom(req)),
    });
  },

  async resetPassword(req: Request, res: Response) {
    const { userId } = getValidated(req, 'params', userIdParams);
    const body = getValidated(req, 'body', resetUserPasswordSchema);
    await userService.resetPassword(userId, body, actorFrom(req));
    sendSuccess(res, { message: 'Password reset. The user has been signed out everywhere.' });
  },
};
