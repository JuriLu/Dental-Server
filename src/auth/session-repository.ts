import type { Collection, Db } from 'mongodb';

export type Session = {
  /** SHA-256 of the token; the token itself is never stored. */
  tokenHash: string;
  userId: string;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
};

export interface SessionRepository {
  insert(session: Session): Promise<void>;
  find(tokenHash: string): Promise<Session | null>;
  touch(tokenHash: string, lastUsedAt: Date, expiresAt: Date): Promise<void>;
  delete(tokenHash: string): Promise<void>;
  deleteAllForUser(userId: string): Promise<void>;
}

type SessionDocument = Omit<Session, 'tokenHash'> & { _id: string };

export class MongoSessionRepository implements SessionRepository {
  public static async create(db: Db): Promise<MongoSessionRepository> {
    const sessions = db.collection<SessionDocument>('sessions');
    // MongoDB removes expired sessions by itself, within a minute or so.
    await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await sessions.createIndex({ userId: 1 });
    return new MongoSessionRepository(sessions);
  }

  private constructor(private readonly sessions: Collection<SessionDocument>) {}

  public async insert({ tokenHash, ...session }: Session): Promise<void> {
    await this.sessions.insertOne({ _id: tokenHash, ...session });
  }

  public async find(tokenHash: string): Promise<Session | null> {
    const found = await this.sessions.findOne({ _id: tokenHash });
    if (!found) return null;
    const { _id, ...session } = found;
    return { tokenHash: _id, ...session };
  }

  public async touch(tokenHash: string, lastUsedAt: Date, expiresAt: Date): Promise<void> {
    await this.sessions.updateOne({ _id: tokenHash }, { $set: { lastUsedAt, expiresAt } });
  }

  public async delete(tokenHash: string): Promise<void> {
    await this.sessions.deleteOne({ _id: tokenHash });
  }

  public async deleteAllForUser(userId: string): Promise<void> {
    await this.sessions.deleteMany({ userId });
  }
}
