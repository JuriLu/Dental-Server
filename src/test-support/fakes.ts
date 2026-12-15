import type { Session, SessionRepository } from '../auth/session-repository';
import type { Clinic } from '../clinic/clinic';
import type { ClinicRepository, StoredClinic } from '../clinic/clinic-repository';
import { EmailTakenError, type UserRepository } from '../users/user-repository';
import type { NewUser, StoredUser, UserPatch } from '../users/user';

/** A clock the test can move. */
export function fakeClock(start = new Date('2026-06-01T10:00:00Z')): { now: () => Date; advance: (ms: number) => void } {
  let current = start;
  return {
    now: () => current,
    advance: (ms) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

export class InMemorySessionRepository implements SessionRepository {
  public readonly sessions = new Map<string, Session>();

  public async insert(session: Session): Promise<void> {
    this.sessions.set(session.tokenHash, session);
  }

  public async find(tokenHash: string): Promise<Session | null> {
    return this.sessions.get(tokenHash) ?? null;
  }

  public async touch(tokenHash: string, lastUsedAt: Date, expiresAt: Date): Promise<void> {
    const session = this.sessions.get(tokenHash);
    if (session) this.sessions.set(tokenHash, { ...session, lastUsedAt, expiresAt });
  }

  public async delete(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
  }

  public async deleteAllForUser(userId: string): Promise<void> {
    for (const [hash, session] of this.sessions) if (session.userId === userId) this.sessions.delete(hash);
  }
}

export class InMemoryUserRepository implements UserRepository {
  public readonly users = new Map<string, StoredUser>();

  public async findByEmail(email: string): Promise<StoredUser | null> {
    return [...this.users.values()].find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null;
  }

  public async findById(id: string): Promise<StoredUser | null> {
    return this.users.get(id) ?? null;
  }

  public async create(user: NewUser): Promise<StoredUser> {
    const stored = { ...user, id: `user-${this.users.size + 1}` };
    this.users.set(stored.id, stored);
    return stored;
  }

  public async update(id: string, { preferences, ...profile }: UserPatch): Promise<StoredUser | null> {
    const user = this.users.get(id);
    if (!user) return null;
    const taken = profile.email !== undefined && (await this.findByEmail(profile.email));
    if (taken && taken.id !== id) throw new EmailTakenError();
    const updated = { ...user, ...profile, preferences: { ...user.preferences, ...preferences } };
    this.users.set(id, updated);
    return updated;
  }

  public async setPasswordHash(id: string, passwordHash: string): Promise<void> {
    const user = this.users.get(id);
    if (user) this.users.set(id, { ...user, passwordHash });
  }
}

export class InMemoryClinicRepository implements ClinicRepository {
  public stored: StoredClinic | null = null;

  public async find(): Promise<StoredClinic | null> {
    return this.stored;
  }

  public async save(clinic: Clinic): Promise<StoredClinic> {
    this.stored = { ...clinic, updatedAt: new Date() };
    return this.stored;
  }
}
