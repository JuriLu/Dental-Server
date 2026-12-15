export type Language = 'en' | 'it' | 'sq';
export const LANGUAGES: readonly Language[] = ['en', 'it', 'sq'];

export type Preferences = {
  language: Language;
  /** date-fns format string. */
  dateFormat: string;
  /** 0 = Sunday, 1 = Monday. */
  weekStartsOn: 0 | 1;
};

/** The contract's `User`: what the API may send. */
export type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'admin';
  preferences: Preferences;
};

/** A user as stored. The hash never leaves the server. */
export type StoredUser = User & { passwordHash: string };

export type NewUser = Omit<StoredUser, 'id'>;

/** `preferences` is merged, so any part of it may be sent. */
export type UserPatch = {
  firstName?: string;
  lastName?: string;
  email?: string;
  preferences?: Partial<Preferences>;
};

export const DEFAULT_PREFERENCES: Preferences = { language: 'en', dateFormat: 'dd/MM/yyyy', weekStartsOn: 1 };

/** Picks the public fields one by one, so a field added to storage is not exposed by accident. */
export function toPublicUser({ id, email, firstName, lastName, role, preferences }: StoredUser): User {
  return { id, email, firstName, lastName, role, preferences };
}
