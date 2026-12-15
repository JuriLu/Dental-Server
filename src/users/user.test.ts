import { describe, expect, it } from 'vitest';

import { DEFAULT_PREFERENCES, LANGUAGES, type StoredUser, toPublicUser } from './user';

describe('toPublicUser', () => {
  it('leaves out the password hash and anything else that is not listed', () => {
    const stored = {
      id: 'u1',
      email: 'a@example.test',
      firstName: 'Ada',
      lastName: 'Admin',
      role: 'admin',
      preferences: DEFAULT_PREFERENCES,
      passwordHash: 'secret',
      emailKey: 'a@example.test',
    } satisfies StoredUser & { emailKey: string };
    expect(toPublicUser(stored)).toEqual({
      id: 'u1',
      email: 'a@example.test',
      firstName: 'Ada',
      lastName: 'Admin',
      role: 'admin',
      preferences: DEFAULT_PREFERENCES,
    });
  });
});

describe('defaults', () => {
  it('start in English with the week on Monday', () => {
    expect(DEFAULT_PREFERENCES).toEqual({ language: 'en', dateFormat: 'dd/MM/yyyy', weekStartsOn: 1 });
    expect(LANGUAGES).toContain(DEFAULT_PREFERENCES.language);
  });
});
