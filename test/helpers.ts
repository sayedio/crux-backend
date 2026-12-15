import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp, type CreateAppOptions } from '@/app';
import { connectDb, disconnectDb } from '@/core/db/connection';

export async function startTestApp(options: CreateAppOptions = {}): Promise<Express> {
  const app = createApp(options);
  await connectDb();
  return app;
}

export async function stopTestApp(): Promise<void> {
  await mongoose.connection.dropDatabase().catch(() => undefined);
  await disconnectDb();
}

/** Removes all documents from every collection (indexes stay). */
export async function clearDatabase(): Promise<void> {
  const collections = await mongoose.connection.listCollections();
  await Promise.all(collections.map((c) => mongoose.connection.collection(c.name).deleteMany({})));
}

export { request };
