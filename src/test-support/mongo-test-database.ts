import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { afterAll, beforeAll, beforeEach } from 'vitest';

import { MongoDatabase } from '../database/mongo-database';

/** The first run downloads a MongoDB binary. */
const STARTUP_TIMEOUT_MS = 300_000;

/**
 * Starts an in-memory MongoDB for the tests of one file and empties it before each test.
 * Call it inside `describe`; read the database with `get()` inside a test or `beforeEach`.
 */
export function useTestDatabase(): { get: () => MongoDatabase } {
  let server: MongoMemoryServer;
  let database: MongoDatabase;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    database = await MongoDatabase.connect(server.getUri(), 'test');
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await database?.close();
    await server?.stop();
  });

  beforeEach(async () => {
    await database.db.dropDatabase();
  });

  return { get: () => database };
}
