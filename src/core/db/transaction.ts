import mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';

/**
 * Runs `fn` in a MongoDB transaction (requires a replica set). The driver retries the callback on
 * transient errors, so `fn` must be safe to run more than once: no event emission, no external calls.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => fn(session), {
      writeConcern: { w: 'majority' },
      readPreference: 'primary',
    });
  } finally {
    await session.endSession();
  }
}
