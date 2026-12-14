import { type Db, MongoClient } from 'mongodb';

import type { Database } from './database';

/** Fail quickly enough for a health check to report it. */
const SERVER_SELECTION_TIMEOUT_MS = 5_000;

export class MongoDatabase implements Database {
  public static async connect(uri: string, name: string): Promise<MongoDatabase> {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS });
    await client.connect();
    return new MongoDatabase(client, client.db(name));
  }

  private constructor(
    private readonly client: MongoClient,
    private readonly db: Db,
  ) {}

  public async ping(): Promise<void> {
    await this.db.command({ ping: 1 });
  }

  public async close(): Promise<void> {
    await this.client.close();
  }
}
