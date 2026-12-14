import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MongoDatabase } from './mongo-database';

/** The first run downloads a MongoDB binary. */
const STARTUP_TIMEOUT_MS = 300_000;

describe('MongoDatabase', () => {
  let server: MongoMemoryServer;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await server?.stop();
  });

  it('answers a ping while connected and rejects after closing', async () => {
    const database = await MongoDatabase.connect(server.getUri(), 'test');
    await expect(database.ping()).resolves.toBeUndefined();
    await database.close();
    await expect(database.ping()).rejects.toThrow();
  });
});
