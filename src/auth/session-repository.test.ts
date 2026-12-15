import { beforeEach, describe, expect, it } from 'vitest';

import { useTestDatabase } from '../test-support/mongo-test-database';
import { MongoSessionRepository, type Session } from './session-repository';

const session = (tokenHash: string, userId = 'u1'): Session => ({
  tokenHash,
  userId,
  createdAt: new Date('2026-06-01T10:00:00Z'),
  lastUsedAt: new Date('2026-06-01T10:00:00Z'),
  expiresAt: new Date('2026-06-15T10:00:00Z'),
});

describe('MongoSessionRepository', () => {
  const test = useTestDatabase();
  let sessions: MongoSessionRepository;

  beforeEach(async () => {
    sessions = await MongoSessionRepository.create(test.get().db);
  });

  it('stores a session and finds it by its token hash', async () => {
    await sessions.insert(session('h1'));
    expect(await sessions.find('h1')).toEqual(session('h1'));
    expect(await sessions.find('other')).toBeNull();
  });

  it('renews a session', async () => {
    await sessions.insert(session('h1'));
    const lastUsedAt = new Date('2026-06-05T10:00:00Z');
    const expiresAt = new Date('2026-06-19T10:00:00Z');
    await sessions.touch('h1', lastUsedAt, expiresAt);
    expect(await sessions.find('h1')).toMatchObject({ lastUsedAt, expiresAt });
  });

  it('deletes one session, or all of a user\'s', async () => {
    await sessions.insert(session('h1'));
    await sessions.insert(session('h2'));
    await sessions.insert(session('h3', 'u2'));
    await sessions.delete('h1');
    expect(await sessions.find('h1')).toBeNull();
    await sessions.deleteAllForUser('u1');
    expect(await sessions.find('h2')).toBeNull();
    expect(await sessions.find('h3')).not.toBeNull();
  });

  it('lets MongoDB expire sessions by themselves', async () => {
    const indexes = await test.get().db.collection('sessions').indexes();
    expect(indexes).toContainEqual(expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }));
  });
});
