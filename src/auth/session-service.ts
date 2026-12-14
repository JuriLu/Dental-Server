import { createHash, randomBytes } from 'node:crypto';

import type { SessionRepository } from './session-repository';

const DAY_MS = 24 * 60 * 60 * 1000;
export const IDLE_LIMIT_MS = 14 * DAY_MS;
export const MAX_AGE_MS = 90 * DAY_MS;
/** Recording every request would add a database write to each one. */
const TOUCH_AFTER_MS = 60 * 60 * 1000;
const TOKEN_BYTES = 32;

/** A fast hash is enough here: the token is long and random, so it cannot be guessed from the hash. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function expiry(createdAt: Date, lastUsedAt: Date): Date {
  return new Date(Math.min(lastUsedAt.getTime() + IDLE_LIMIT_MS, createdAt.getTime() + MAX_AGE_MS));
}

export class SessionService {
  public constructor(
    private readonly sessions: SessionRepository,
    private readonly clock: () => Date,
  ) {}

  /** Returns the new token. This is the only time it exists on the server. */
  public async start(userId: string): Promise<string> {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const now = this.clock();
    await this.sessions.insert({
      tokenHash: hashToken(token),
      userId,
      createdAt: now,
      lastUsedAt: now,
      expiresAt: expiry(now, now),
    });
    return token;
  }

  /** The signed-in user's id, or `null` when the token is unknown, revoked or expired. */
  public async resolve(token: string): Promise<string | null> {
    const session = await this.sessions.find(hashToken(token));
    const now = this.clock();
    // Checked here too, because the database removes expired sessions with a delay.
    if (!session || session.expiresAt <= now) return null;
    if (now.getTime() - session.lastUsedAt.getTime() >= TOUCH_AFTER_MS) {
      await this.sessions.touch(session.tokenHash, now, expiry(session.createdAt, now));
    }
    return session.userId;
  }

  public async end(token: string): Promise<void> {
    await this.sessions.delete(hashToken(token));
  }
}
