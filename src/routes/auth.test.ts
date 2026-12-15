import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import { WINDOW_MS } from '../auth/login-throttle';
import { MongoSessionRepository } from '../auth/session-repository';
import { IDLE_LIMIT_MS, MAX_AGE_MS } from '../auth/session-service';
import { loadConfig } from '../config/app-config';
import { MongoDatabase } from '../database/mongo-database';
import { createRepositories } from '../database/repositories';
import { saveAdmin } from '../users/save-admin';
import { MongoUserRepository } from '../users/user-repository';

const STARTUP_TIMEOUT_MS = 300_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://unused' });
const credentials = { email: 'owner@example.test', password: 'correct horse battery' };
const wrong = { ...credentials, password: 'nope' };
type Reply = Promise<LightMyRequestResponse>;

describe('auth', () => {
  let server: MongoMemoryServer;
  let database: MongoDatabase;
  let users: MongoUserRepository;
  let sessions: MongoSessionRepository;
  let app: FastifyInstance;
  let now: Date;

  const login = (payload: object = credentials, remoteAddress = '10.0.0.1'): Reply =>
    app.inject({ method: 'POST', url: '/api/auth/login', payload, remoteAddress });
  const token = async (): Promise<string> => (await login()).json().token;
  const bearer = (value: string): { authorization: string } => ({ authorization: `Bearer ${value}` });
  const me = (value: string): Reply => app.inject({ url: '/api/me', headers: bearer(value) });
  const patchMe = (value: string, payload: object): Reply =>
    app.inject({ method: 'PATCH', url: '/api/me', payload, headers: bearer(value) });
  const advance = (ms: number): void => void (now = new Date(now.getTime() + ms));

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    database = await MongoDatabase.connect(server.getUri(), 'test');
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await database?.close();
    await server?.stop();
  });

  beforeEach(async () => {
    await database.db.dropDatabase();
    users = await MongoUserRepository.create(database.db);
    sessions = await MongoSessionRepository.create(database.db);
    await saveAdmin(users, sessions, { ...credentials, firstName: 'Ada', lastName: 'Admin' });
    now = new Date();
    app = await buildApp({ ...(await createRepositories(database.db)), config, database, clock: () => now });
  });

  it('logs in, ignoring the letter case of the email, and never returns the password hash', async () => {
    const response = await login({ ...credentials, email: 'Owner@Example.test' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json().user).toEqual({
      id: expect.any(String),
      email: credentials.email,
      firstName: 'Ada',
      lastName: 'Admin',
      role: 'admin',
      preferences: { language: 'en', dateFormat: 'dd/MM/yyyy', weekStartsOn: 1 },
    });
    expect((await me(response.json().token)).json()).toEqual(response.json().user);
  });

  it('stores neither the password nor the token', async () => {
    const value = await token();
    const stored = JSON.stringify([
      await database.db.collection('users').find().toArray(),
      await database.db.collection('sessions').find().toArray(),
    ]);
    expect(stored).toContain('$argon2id$');
    expect(stored).not.toContain(credentials.password);
    expect(stored).not.toContain(value);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const badPassword = await login(wrong);
    const unknownEmail = await login({ email: 'other@example.test', password: 'nope' });
    expect(badPassword.statusCode).toBe(401);
    expect(unknownEmail.json()).toEqual(badPassword.json());
  });

  it('refuses a query operator in place of a value', async () => {
    expect((await login({ email: { $ne: '' }, password: 'x' })).statusCode).toBe(400);
  });

  it('blocks a client after 5 failures, even with the right password, for 15 minutes', async () => {
    const codes = await Promise.all(Array.from({ length: 7 }, () => login(wrong).then((r) => r.statusCode)));
    expect(codes.filter((code) => code === 401)).toHaveLength(5);
    const blocked = await login();
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBe(WINDOW_MS / 1000);
    expect((await login(credentials, '10.0.0.2')).statusCode).toBe(200);
    advance(WINDOW_MS);
    expect((await login()).statusCode).toBe(200);
  });

  it.each([
    [0, 429], // the header is ignored, so a client cannot dodge the limit by inventing addresses
    [1, 401], // behind one proxy, each forwarded address is its own client
  ])('with %i trusted proxies answers %i to a new forwarded address', async (trustProxyHops, expected) => {
    app = await buildApp({ ...(await createRepositories(database.db)), config: { ...config, trustProxyHops }, database });
    const from = (address: string): Reply =>
      app.inject({ method: 'POST', url: '/api/auth/login', payload: wrong, headers: { 'x-forwarded-for': address } });
    for (let i = 0; i < 5; i++) await from('203.0.113.1');
    expect((await from('203.0.113.2')).statusCode).toBe(expected);
  });

  it('forgets earlier failures after a successful login', async () => {
    for (let i = 0; i < 4; i++) await login(wrong);
    expect((await login()).statusCode).toBe(200);
    for (let i = 0; i < 5; i++) expect((await login(wrong)).statusCode).toBe(401);
  });

  it.each([undefined, 'Bearer unknown', 'Basic abc'])('answers 401 to the authorization %j', async (authorization) => {
    const headers = authorization ? { authorization } : {};
    expect((await app.inject({ url: '/api/me', headers })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers })).statusCode).toBe(401);
  });

  it('revokes only the token that logs out', async () => {
    const [first, second] = [await token(), await token()];
    const response = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: bearer(first) });
    expect(response.statusCode).toBe(204);
    expect((await me(first)).statusCode).toBe(401);
    expect((await me(second)).statusCode).toBe(200);
  });

  it('ends a session after 14 days unused', async () => {
    const value = await token();
    advance(IDLE_LIMIT_MS - 1000);
    expect((await me(value)).statusCode).toBe(200); // using it starts the 14 days again
    advance(IDLE_LIMIT_MS - 1000);
    expect((await me(value)).statusCode).toBe(200);
    advance(IDLE_LIMIT_MS);
    expect((await me(value)).statusCode).toBe(401);
  });

  it('ends a session after 90 days however often it is used', async () => {
    const value = await token();
    for (let elapsed = 10 * DAY_MS; elapsed < MAX_AGE_MS; elapsed += 10 * DAY_MS) {
      advance(10 * DAY_MS);
      expect((await me(value)).statusCode).toBe(200);
    }
    advance(10 * DAY_MS);
    expect((await me(value)).statusCode).toBe(401);
  });

  it('merges preferences and updates the profile', async () => {
    const response = await patchMe(await token(), { firstName: 'Arta', preferences: { language: 'sq' } });
    expect(response.json()).toMatchObject({
      firstName: 'Arta',
      lastName: 'Admin',
      preferences: { language: 'sq', dateFormat: 'dd/MM/yyyy', weekStartsOn: 1 },
    });
  });

  it.each([{ role: 'admin' }, { passwordHash: 'x' }, { email: 'nope' }, { preferences: { language: 'de' } }])(
    'refuses the profile change %j',
    async (payload) => {
      expect((await patchMe(await token(), payload)).statusCode).toBe(400);
    },
  );

  it('refuses an email that another account has', async () => {
    const other = { email: 'two@example.test', firstName: 'B', lastName: 'C', password: 'another long one' };
    await saveAdmin(users, sessions, other);
    const response = await patchMe(await token(), { email: 'TWO@example.test' });
    expect(response.json()).toMatchObject({ error: 'ValidationError', fields: { email: 'Already in use.' } });
  });

  it('changes the password and signs out everywhere when the admin is saved again', async () => {
    const value = await token();
    const password = 'a brand new password';
    const result = await saveAdmin(users, sessions, { ...credentials, password, firstName: '', lastName: '' });
    expect(result).toBe('password-reset');
    expect((await me(value)).statusCode).toBe(401);
    expect((await login()).statusCode).toBe(401);
    expect((await login({ ...credentials, password })).statusCode).toBe(200);
  });

  it('refuses a short admin password', async () => {
    const input = { email: 'x@example.test', firstName: 'X', lastName: 'Y', password: 'short' };
    await expect(saveAdmin(users, sessions, input)).rejects.toThrow('at least 12');
  });
});
