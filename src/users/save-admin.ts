import { hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../auth/password-hasher';
import type { SessionRepository } from '../auth/session-repository';
import { DEFAULT_PREFERENCES } from './user';
import type { UserRepository } from './user-repository';

export type AdminInput = { email: string; firstName: string; lastName: string; password: string };

/** Why the password cannot be used, or `null` if it can. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  return null;
}

/** Creates the admin, or gives an existing one a new password and signs it out everywhere. */
export async function saveAdmin(
  users: UserRepository,
  sessions: SessionRepository,
  { email, firstName, lastName, password }: AdminInput,
): Promise<'created' | 'password-reset'> {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const passwordHash = await hashPassword(password);

  const existing = await users.findByEmail(email);
  if (existing) {
    await users.setPasswordHash(existing.id, passwordHash);
    await sessions.deleteAllForUser(existing.id);
    return 'password-reset';
  }

  await users.create({ email, firstName, lastName, role: 'admin', preferences: DEFAULT_PREFERENCES, passwordHash });
  return 'created';
}
