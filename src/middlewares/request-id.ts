import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { requestContext } from '@/core/http/request-context';

const VALID_ID = /^[\w-]{8,64}$/;

/** Accepts a well-formed incoming X-Request-ID, otherwise generates one. Starts the async context. */
export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  const id = incoming && VALID_ID.test(incoming) ? incoming : randomUUID();
  req.id = id;
  req.validated = {};
  res.setHeader('X-Request-ID', id);
  requestContext.run({ requestId: id }, next);
};
