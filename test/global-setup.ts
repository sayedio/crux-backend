import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { TestProject } from 'vitest/node';

let replSet: MongoMemoryReplSet | undefined;

/**
 * Starts ONE single-node replica set (transactions need a replica set) for the whole run.
 * Each test file then connects to its own database name on it.
 * Set TEST_MONGO_URI to reuse an existing replica set instead of downloading/starting mongod.
 */
export async function setup(project: TestProject): Promise<void> {
  const external = process.env['TEST_MONGO_URI'];
  if (external) {
    project.provide('mongoUri', external);
    return;
  }
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  project.provide('mongoUri', replSet.getUri());
}

export async function teardown(): Promise<void> {
  await replSet?.stop();
}

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}
