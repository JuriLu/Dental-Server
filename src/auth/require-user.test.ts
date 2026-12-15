import Fastify, { type FastifyInstance } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';

import { fakeClock, InMemorySessionRepository, InMemoryUserRepository } from '../test-support/fakes';
import { DEFAULT_PREFERENCES } from '../users/user';
import { requireUser, signedIn } from './require-user';
import { SessionService } from './session-service';

describe('requireUser', () => {
  let app: FastifyInstance;
  let sessions: SessionService;
  let users: InMemoryUserRepository;

  beforeEach(async () => {
    users = new InMemoryUserRepository();
    sessions = new SessionService(new InMemorySessionRepository(), fakeClock().now);
    app = Fastify();
    app.decorateRequest('user', null);
    app.decorateRequest('token', null);
    app.addHook('onRequest', requireUser(sessions, users));
    app.get('/who', async (request) => ({ id: signedIn(request).user.id, token: signedIn(request).token }));
    await app.ready();
  });

  const newUser = (): ReturnType<InMemoryUserRepository['create']> =>
    users.create({
      email: 'a@example.test',
      firstName: 'A',
      lastName: 'B',
      role: 'admin',
      preferences: DEFAULT_PREFERENCES,
      passwordHash: 'x',
    });

  it('lets a valid bearer token through and exposes the user and token', async () => {
    const user = await newUser();
    const token = await sessions.start(user.id);
    const response = await app.inject({ url: '/who', headers: { authorization: `Bearer ${token}` } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ id: user.id, token });
  });

  it.each([
    ['no header', undefined],
    ['another scheme', 'Basic abc'],
    ['an empty token', 'Bearer '],
    ['a token with odd characters', 'Bearer a b'],
    ['an unknown token', 'Bearer unknown-token'],
  ])('answers 401 for %s', async (_name, authorization) => {
    const response = await app.inject({ url: '/who', headers: authorization ? { authorization } : {} });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'Unauthorized', message: 'Missing or invalid token.' });
  });

  it('answers 401 when the session belongs to a user that no longer exists', async () => {
    const token = await sessions.start('deleted-user');
    const response = await app.inject({ url: '/who', headers: { authorization: `Bearer ${token}` } });
    expect(response.statusCode).toBe(401);
  });
});

describe('signedIn', () => {
  it('refuses a request that no `requireUser` hook has seen', () => {
    const request = { user: null, token: null } as Parameters<typeof signedIn>[0];
    expect(() => signedIn(request)).toThrow('Route is not protected by requireUser');
  });
});
