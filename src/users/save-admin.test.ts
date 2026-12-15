import { beforeEach, describe, expect, it } from 'vitest';

import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, verifyPassword } from '../auth/password-hasher';
import { InMemorySessionRepository, InMemoryUserRepository } from '../test-support/fakes';
import { passwordProblem, saveAdmin } from './save-admin';

const admin = { email: 'owner@example.test', firstName: 'Ada', lastName: 'Admin', password: 'correct horse battery' };

describe('passwordProblem', () => {
  it('accepts lengths from the minimum to the maximum', () => {
    expect(passwordProblem('x'.repeat(MIN_PASSWORD_LENGTH))).toBeNull();
    expect(passwordProblem('x'.repeat(MAX_PASSWORD_LENGTH))).toBeNull();
  });

  it('says what is wrong with a short or long password', () => {
    expect(passwordProblem('x'.repeat(MIN_PASSWORD_LENGTH - 1))).toBe('Use at least 12 characters.');
    expect(passwordProblem('x'.repeat(MAX_PASSWORD_LENGTH + 1))).toBe('Use at most 128 characters.');
  });
});

describe('saveAdmin', () => {
  let users: InMemoryUserRepository;
  let sessions: InMemorySessionRepository;

  beforeEach(() => {
    users = new InMemoryUserRepository();
    sessions = new InMemorySessionRepository();
  });

  it('creates an admin with a hashed password and the default preferences', async () => {
    expect(await saveAdmin(users, sessions, admin)).toBe('created');
    const stored = await users.findByEmail(admin.email);
    expect(stored).toMatchObject({ role: 'admin', firstName: 'Ada', preferences: { language: 'en' } });
    expect(stored?.passwordHash).not.toContain(admin.password);
    expect(await verifyPassword(admin.password, stored?.passwordHash ?? '')).toBe(true);
  });

  it('gives an existing admin a new password and signs it out everywhere', async () => {
    await saveAdmin(users, sessions, admin);
    const existing = await users.findByEmail(admin.email);
    const before = existing?.passwordHash;
    await sessions.insert({
      tokenHash: 't',
      userId: existing?.id ?? '',
      createdAt: new Date(),
      lastUsedAt: new Date(),
      expiresAt: new Date(),
    });

    expect(await saveAdmin(users, sessions, { ...admin, password: 'another long password' })).toBe('password-reset');
    const updated = await users.findByEmail(admin.email);
    expect(updated?.passwordHash).not.toBe(before);
    expect(await verifyPassword('another long password', updated?.passwordHash ?? '')).toBe(true);
    expect(sessions.sessions.size).toBe(0);
    expect(users.users.size).toBe(1);
  });

  it('refuses a weak password and saves nothing', async () => {
    await expect(saveAdmin(users, sessions, { ...admin, password: 'short' })).rejects.toThrow('Use at least 12 characters.');
    expect(users.users.size).toBe(0);
  });
});
