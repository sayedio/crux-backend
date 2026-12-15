import type { Request, RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '@/core/errors/app-error';
import { zodIssuesToDetails } from '@/core/errors/normalize-error';
import { ERROR_CODES, type ErrorDetail } from '@/shared';
import type { RequestPart } from '@/core/http/validated';

type Schemas = Partial<Record<RequestPart, ZodType>>;

/**
 * Validates params/query/body with Zod before the controller runs. Validated (typed, coerced) values go to
 * `req.validated.*`. `req.query` is a read-only getter in Express 5, so it is never reassigned.
 */
export const validate =
  (schemas: Schemas): RequestHandler =>
  (req, _res, next) => {
    const details: ErrorDetail[] = [];
    const validated: Request['validated'] = {};
    for (const part of ['params', 'query', 'body'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      // Express 5 leaves req.body undefined when nothing was parsed.
      const result = schema.safeParse((req[part] as unknown) ?? {});
      if (result.success) validated[part] = result.data;
      else details.push(...zodIssuesToDetails(result.error.issues, part));
    }
    if (details.length) {
      throw AppError.unprocessable('Some fields need attention.', ERROR_CODES.VALIDATION_FAILED, details);
    }
    req.validated = validated;
    if (validated.body !== undefined) req.body = validated.body;
    next();
  };
