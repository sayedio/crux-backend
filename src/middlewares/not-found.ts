import type { RequestHandler } from 'express';
import { AppError } from '@/core/errors/app-error';
import { ERROR_CODES } from '@/shared';

export const notFound: RequestHandler = (req) => {
  throw AppError.notFound(`Route ${req.method} ${req.path} not found.`, ERROR_CODES.ROUTE_NOT_FOUND);
};
