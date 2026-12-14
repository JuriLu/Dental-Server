import { describe, expect, it } from 'vitest';

import { buildApp } from './app';
import type { SessionRepository } from './auth/session-repository';
import { loadConfig } from './config/app-config';
import type { Database } from './database/database';
import type { UserRepository } from './users/user-repository';

const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://unused' });
const healthy: Database = { ping: async () => {}, close: async () => {} };
const broken: Database = { ping: () => Promise.reject(new Error('down')), close: async () => {} };

// These tests never reach the accounts.
const accounts = { users: {} as UserRepository, sessions: {} as SessionRepository };

const bodySchema = {
  type: 'object',
  required: ['name'],
  additionalProperties: false,
  properties: {
    name: { type: 'string' },
    items: { type: 'array', items: { type: 'object', properties: { qty: { type: 'number' } } } },
  },
};

describe('buildApp', () => {
  it('reports health with security headers', async () => {
    const app = await buildApp({ ...accounts, config, database: healthy });
    const response = await app.inject('/health');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok' });
    expect(response.headers['strict-transport-security']).toBeDefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('answers 503 when the database is down', async () => {
    const app = await buildApp({ ...accounts, config, database: broken });
    expect((await app.inject('/health')).statusCode).toBe(503);
  });

  it('allows only listed web origins', async () => {
    const app = await buildApp({ ...accounts, config, database: healthy });
    const allowed = await app.inject({ url: '/health', headers: { origin: 'http://localhost:8081' } });
    const other = await app.inject({ url: '/health', headers: { origin: 'https://evil.example' } });
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:8081');
    expect(allowed.headers['access-control-expose-headers']).toBe('X-Total-Count');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it.each([
    [{}, { name: 'Required.' }],
    [{ name: { $gt: '' } }, { name: 'must be string' }],
    [{ name: 'a', role: 'admin' }, { role: 'Unknown field.' }],
    [{ name: 'a', items: [{ qty: '1' }] }, { 'items[0].qty': 'must be number' }],
  ])('rejects the body %j', async (payload, fields) => {
    const app = await buildApp({ ...accounts, config, database: healthy });
    app.post('/things', { schema: { body: bodySchema } }, async () => ({}));
    const response = await app.inject({ method: 'POST', url: '/things', payload });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'ValidationError', message: 'Some fields are invalid.', fields });
  });

  it('keeps search text and error details out of the log and the response', async () => {
    const lines: string[] = [];
    const app = await buildApp({ ...accounts, config, database: healthy, logStream: { write: (line) => void lines.push(line) } });
    app.get('/boom', async () => {
      throw new Error('duplicate key: Arta Hoxha');
    });
    const response = await app.inject('/boom?q=Hoxha');
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('Hoxha');
    expect(lines.join('')).toContain('/boom');
    expect(lines.join('')).not.toContain('Hoxha');
  });
});
