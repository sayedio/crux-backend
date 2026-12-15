interface MongoLikeError {
  code?: number;
  keyPattern?: Record<string, unknown>;
  keyValue?: Record<string, unknown>;
}

/** True for E11000 duplicate key errors, optionally limited to one indexed field. */
export function isDuplicateKeyError(err: unknown, field?: string): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as MongoLikeError;
  if (e.code !== 11000) return false;
  if (!field) return true;
  const keys = Object.keys(e.keyPattern ?? e.keyValue ?? {});
  return keys.includes(field);
}
