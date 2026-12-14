import { randomUUID } from 'node:crypto';

import { type Collection, type Db, MongoServerError } from 'mongodb';

import type { NewUser, StoredUser, UserPatch } from './user';

export class EmailTakenError extends Error {
  public override name: string = 'EmailTakenError';
}

export interface UserRepository {
  /** Ignores letter case. */
  findByEmail(email: string): Promise<StoredUser | null>;
  findById(id: string): Promise<StoredUser | null>;
  create(user: NewUser): Promise<StoredUser>;
  /** Rejects with `EmailTakenError` if another user has the new email. */
  update(id: string, patch: UserPatch): Promise<StoredUser | null>;
  setPasswordHash(id: string, passwordHash: string): Promise<void>;
}

/** `emailKey` is the lower-case email, for lookups and the unique index. */
type UserDocument = NewUser & { _id: string; emailKey: string; createdAt: Date; updatedAt: Date };

const DUPLICATE_KEY = 11000;

function toUser({ _id, email, firstName, lastName, role, preferences, passwordHash }: UserDocument): StoredUser {
  return { id: _id, email, firstName, lastName, role, preferences, passwordHash };
}

export class MongoUserRepository implements UserRepository {
  public static async create(db: Db): Promise<MongoUserRepository> {
    const users = db.collection<UserDocument>('users');
    await users.createIndex({ emailKey: 1 }, { unique: true });
    return new MongoUserRepository(users);
  }

  private constructor(private readonly users: Collection<UserDocument>) {}

  public async findByEmail(email: string): Promise<StoredUser | null> {
    const found = await this.users.findOne({ emailKey: email.toLowerCase() });
    return found && toUser(found);
  }

  public async findById(id: string): Promise<StoredUser | null> {
    const found = await this.users.findOne({ _id: id });
    return found && toUser(found);
  }

  public async create(user: NewUser): Promise<StoredUser> {
    const now = new Date();
    const document = { ...user, _id: randomUUID(), emailKey: user.email.toLowerCase(), createdAt: now, updatedAt: now };
    await this.users.insertOne(document);
    return toUser(document);
  }

  public async update(id: string, patch: UserPatch): Promise<StoredUser | null> {
    const { preferences, ...profile } = patch;
    const changes: Record<string, unknown> = { ...profile, updatedAt: new Date() };
    if (profile.email !== undefined) changes.emailKey = profile.email.toLowerCase();
    for (const [key, value] of Object.entries(preferences ?? {})) changes[`preferences.${key}`] = value;

    try {
      const updated = await this.users.findOneAndUpdate({ _id: id }, { $set: changes }, { returnDocument: 'after' });
      return updated && toUser(updated);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) throw new EmailTakenError();
      throw error;
    }
  }

  public async setPasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.users.updateOne({ _id: id }, { $set: { passwordHash, updatedAt: new Date() } });
  }
}
