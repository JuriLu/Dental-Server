import { beforeEach, describe, expect, it } from 'vitest';

import { useTestDatabase } from '../test-support/mongo-test-database';
import { DEFAULT_PREFERENCES, type NewUser } from './user';
import { EmailTakenError, MongoUserRepository } from './user-repository';

const newUser = (email = 'Ada@Example.test'): NewUser => ({
  email,
  firstName: 'Ada',
  lastName: 'Admin',
  role: 'admin',
  preferences: DEFAULT_PREFERENCES,
  passwordHash: 'hash',
});

describe('MongoUserRepository', () => {
  const test = useTestDatabase();
  let users: MongoUserRepository;

  beforeEach(async () => {
    users = await MongoUserRepository.create(test.get().db);
  });

  it('creates a user with an id and finds it by id', async () => {
    const created = await users.create(newUser());
    expect(created).toEqual({ ...newUser(), id: expect.any(String) });
    expect(await users.findById(created.id)).toEqual(created);
    expect(await users.findById('missing')).toBeNull();
  });

  it('finds a user by email, ignoring letter case', async () => {
    const created = await users.create(newUser());
    expect(await users.findByEmail('ada@example.test')).toEqual(created);
    expect(await users.findByEmail('ADA@EXAMPLE.TEST')).toEqual(created);
    expect(await users.findByEmail('other@example.test')).toBeNull();
  });

  it('refuses a second user whose email differs only in letter case', async () => {
    await users.create(newUser('ada@example.test'));
    await expect(users.create(newUser('ADA@example.test'))).rejects.toThrow(/duplicate key/);
  });

  describe('update', () => {
    it('changes the profile and the email lookup', async () => {
      const created = await users.create(newUser());
      const updated = await users.update(created.id, { firstName: 'Grace', email: 'Grace@Example.test' });
      expect(updated).toMatchObject({ firstName: 'Grace', email: 'Grace@Example.test', lastName: 'Admin' });
      expect(await users.findByEmail('grace@example.test')).toEqual(updated);
      expect(await users.findByEmail('ada@example.test')).toBeNull();
    });

    it('merges preferences instead of replacing them', async () => {
      const created = await users.create(newUser());
      const updated = await users.update(created.id, { preferences: { language: 'sq' } });
      expect(updated?.preferences).toEqual({ ...DEFAULT_PREFERENCES, language: 'sq' });
    });

    it('rejects with EmailTakenError when another user has the email', async () => {
      await users.create(newUser('a@example.test'));
      const second = await users.create(newUser('b@example.test'));
      await expect(users.update(second.id, { email: 'A@example.test' })).rejects.toBeInstanceOf(EmailTakenError);
    });

    it('lets a user keep its own email', async () => {
      const created = await users.create(newUser());
      await expect(users.update(created.id, { email: 'ada@example.test' })).resolves.toMatchObject({ email: 'ada@example.test' });
    });

    it('returns null for an unknown user', async () => {
      expect(await users.update('missing', { firstName: 'X' })).toBeNull();
    });
  });

  it('sets a new password hash', async () => {
    const created = await users.create(newUser());
    await users.setPasswordHash(created.id, 'new-hash');
    expect((await users.findById(created.id))?.passwordHash).toBe('new-hash');
  });
});
