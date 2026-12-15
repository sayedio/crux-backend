import mongoose from 'mongoose';
import { env, isProduction, isVercel } from '@/config/env';
import { logger } from '../logger';

mongoose.set('strictQuery', true);
// In production, indexes are created by `npm run db:indexes`, not at boot (keeps cold starts fast).
mongoose.set('autoIndex', !isProduction);
mongoose.set('translateAliases', false);

let connecting: Promise<void> | null = null;

/** Idempotent and concurrency-safe: concurrent callers share one connection attempt. */
export function connectDb(): Promise<void> {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  connecting ??= mongoose
    .connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
      // Serverless instances multiply; keep each instance's pool small there.
      maxPoolSize: isVercel ? 5 : 20,
    })
    .then(() => {
      logger.info({ db: mongoose.connection.name }, 'MongoDB connected');
    })
    .catch((err: unknown) => {
      connecting = null;
      throw err;
    });
  return connecting;
}

export async function disconnectDb(): Promise<void> {
  connecting = null;
  await mongoose.disconnect();
}

/** Round-trips to the server; used by /health/ready. */
export async function pingDb(timeoutMs = 1000): Promise<boolean> {
  const db = mongoose.connection.db;
  if (mongoose.connection.readyState !== 1 || !db) return false;
  try {
    await Promise.race([
      db.admin().command({ ping: 1 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('ping timeout')), timeoutMs)),
    ]);
    return true;
  } catch {
    return false;
  }
}
