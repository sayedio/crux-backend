import mongoose from 'mongoose';
import { ZodError, type core } from 'zod';
import { ERROR_CODES, type ErrorDetail } from '@/shared';
import { isDuplicateKeyError } from '../db/mongo-errors';
import { AppError } from './app-error';

type Location = NonNullable<ErrorDetail['location']>;

export function zodIssuesToDetails(issues: readonly core.$ZodIssue[], location: Location): ErrorDetail[] {
  const details: ErrorDetail[] = [];
  for (const issue of issues) {
    const path = issue.path.map(String);
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        details.push({
          location,
          field: [...path, key].join('.'),
          message: 'Unknown field',
          code: issue.code,
        });
      }
      continue;
    }
    const detail: ErrorDetail = { location, message: issue.message, code: issue.code };
    if (path.length) detail.field = path.join('.');
    details.push(detail);
  }
  return details;
}

function mongooseValidationToDetails(err: mongoose.Error.ValidationError): ErrorDetail[] {
  return Object.values(err.errors).map((e) => ({
    location: 'body' as const,
    field: e.path,
    message: e.message,
    code: e.kind,
  }));
}

interface HttpLikeError {
  status?: number;
  statusCode?: number;
  type?: string;
  expose?: boolean;
  message?: string;
}

function asHttpLike(err: unknown): HttpLikeError | undefined {
  return typeof err === 'object' && err !== null ? (err as HttpLikeError) : undefined;
}

/** Turns anything thrown into an AppError. Order matters: most specific first. */
export function normalizeError(err: unknown): AppError {
  if (err instanceof AppError) return err;

  if (err instanceof ZodError) {
    return AppError.unprocessable(
      'Some fields need attention.',
      ERROR_CODES.VALIDATION_FAILED,
      zodIssuesToDetails(err.issues, 'body'),
    );
  }
  if (err instanceof mongoose.Error.CastError) {
    return AppError.badRequest('That ID is not valid.', ERROR_CODES.INVALID_ID);
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return AppError.unprocessable(
      'Some fields need attention.',
      ERROR_CODES.VALIDATION_FAILED,
      mongooseValidationToDetails(err),
    );
  }
  // Services map known unique indexes to specific codes first; this is the generic fallback.
  if (isDuplicateKeyError(err)) {
    return AppError.conflict('This record already exists.', ERROR_CODES.VALIDATION_FAILED);
  }

  const http = asHttpLike(err);
  if (http?.type === 'entity.parse.failed') {
    return AppError.badRequest('The request body is not valid JSON.', ERROR_CODES.MALFORMED_JSON);
  }
  if (http?.type === 'entity.too.large') {
    return new AppError({
      statusCode: 413,
      code: ERROR_CODES.PAYLOAD_TOO_LARGE,
      message: 'The request body is too large.',
    });
  }
  const status = http?.status ?? http?.statusCode;
  if (status !== undefined && status >= 400 && status < 500 && http?.expose) {
    return new AppError({
      statusCode: status,
      code: status === 400 ? ERROR_CODES.MALFORMED_JSON : ERROR_CODES.VALIDATION_FAILED,
      message: 'The request could not be processed.',
    });
  }

  return AppError.internal(err);
}
