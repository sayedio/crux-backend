import type { Request } from 'express';
import type { z, ZodType } from 'zod';

export type RequestPart = 'params' | 'query' | 'body';

/** Typed accessor for what the `validate()` middleware stored. The schema argument only drives the type. */
export function getValidated<S extends ZodType>(req: Request, part: RequestPart, _schema: S): z.output<S> {
  return req.validated[part] as z.output<S>;
}
