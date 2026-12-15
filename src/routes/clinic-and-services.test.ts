import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import { DEFAULT_CLINIC } from '../clinic/clinic';
import { loadConfig } from '../config/app-config';
import { MongoDatabase } from '../database/mongo-database';
import { createRepositories, type Repositories } from '../database/repositories';
import { importMockData } from '../import/import-mock-data';
import { saveAdmin } from '../users/save-admin';

const STARTUP_TIMEOUT_MS = 300_000;
const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://unused' });
const credentials = { email: 'owner@example.test', password: 'correct horse battery' };
const filling = { name: 'Composite filling', category: 'Restorative', prices: { ALL: 5000, EUR: 45 } };

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

describe('clinic and services', () => {
  let server: MongoMemoryServer;
  let database: MongoDatabase;
  let repositories: Repositories;
  let app: FastifyInstance;
  let authorization: string;

  const send = (method: Method, url: string, payload?: object): Promise<LightMyRequestResponse> =>
    app.inject({ method, url: `/api${url}`, headers: { authorization }, ...(payload && { payload }) });
  const create = async (service: object): Promise<string> => (await send('POST', '/services', service)).json().id;
  const names = async (query: string): Promise<string[]> =>
    (await send('GET', `/services${query}`)).json().map((service: { name: string }) => service.name);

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
    repositories = await createRepositories(database.db);
    await saveAdmin(repositories.users, repositories.sessions, { ...credentials, firstName: 'A', lastName: 'B' });
    app = await buildApp({ config, database, ...repositories });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: credentials });
    authorization = `Bearer ${login.json().token}`;
  });

  it.each(['/api/clinic', '/api/services'])('requires a login for %s', async (url) => {
    expect((await app.inject(url)).statusCode).toBe(401);
  });

  it('answers with a blank profile before one is saved', async () => {
    expect((await send('GET', '/clinic')).json()).toEqual({ ...DEFAULT_CLINIC, updatedAt: '1970-01-01T00:00:00.000Z' });
  });

  it('replaces the profile and reads it back', async () => {
    const profile = { ...DEFAULT_CLINIC, name: 'Smile', dentist: { ...DEFAULT_CLINIC.dentist, firstName: 'Ana' } };
    const saved = await send('PUT', '/clinic', profile);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject(profile);
    expect((await send('GET', '/clinic')).json()).toEqual(saved.json());
  });

  it('keeps the invoice numbering when a PUT leaves it out', async () => {
    await send('PATCH', '/clinic', { invoice: { prefix: 'INV', nextNumber: 41, validityDays: 10 } });
    const saved = await send('PUT', '/clinic', { name: 'Smile' });
    expect(saved.json().invoice).toMatchObject({ prefix: 'INV', nextNumber: 41 });
  });

  it('merges only the top level on PATCH', async () => {
    await send('PATCH', '/clinic', { city: 'Tirana', dentist: { firstName: 'Ana', degree: 'DDS' } });
    const saved = await send('PATCH', '/clinic', { dentist: { lastName: 'Hoxha' } });
    expect(saved.json()).toMatchObject({ city: 'Tirana', dentist: { firstName: '', lastName: 'Hoxha', degree: null } });
  });

  it.each([
    [{ name: '  ' }, 'name', 'Required.'],
    [{ name: 'a', updatedAt: 'x' }, 'updatedAt', 'Unknown field.'],
    [{ name: 'a', defaultCurrency: 'USD' }, 'defaultCurrency', expect.any(String)],
    [{ name: 'a', workingHours: { start: '8' } }, 'workingHours.start', expect.any(String)],
    [{ name: 'a', invoice: { prefix: 'PF' } }, 'invoice.nextNumber', 'Required.'],
  ])('refuses the profile %j', async (payload, field, message) => {
    const response = await send('PUT', '/clinic', payload);
    expect(response.statusCode).toBe(400);
    expect(response.json().fields).toEqual({ [field]: message });
  });

  it('creates a service with all three translations and server-owned fields', async () => {
    const response = await send('POST', '/services', { ...filling, translations: { it: ' Otturazione ', sq: '' } });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      ...filling,
      id: expect.any(String),
      active: true,
      translations: { en: null, it: 'Otturazione', sq: null },
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
  });

  it('updates, then deletes into the trash', async () => {
    const id = await create(filling);
    expect((await send('PATCH', `/services/${id}`, { active: false })).json()).toMatchObject({
      name: filling.name,
      active: false,
    });
    expect((await send('PUT', `/services/${id}`, { ...filling, name: 'Filling' })).json().active).toBe(true);

    expect((await send('DELETE', `/services/${id}`)).json()).toEqual({});
    expect((await send('GET', `/services/${id}`)).statusCode).toBe(404);
    expect((await send('DELETE', `/services/${id}`)).statusCode).toBe(404);
    const trashed = await database.db.collection('trash').findOne({ collection: 'services' });
    expect(trashed?.record).toMatchObject({ _id: id, name: 'Filling' });
  });

  it.each([{ name: 'x' }, { ...filling, prices: { ALL: -1, EUR: 1 } }, { ...filling, id: 'mine' }])(
    'refuses the service %j',
    async (payload) => {
      expect((await send('POST', '/services', payload)).statusCode).toBe(400);
    },
  );

  it('searches, filters, sorts and pages like the mock', async () => {
    await create({ ...filling, translations: { sq: 'Mbushje' } });
    await create({ name: 'crown', category: 'Prosthetics', prices: { ALL: 30000, EUR: 260 } });
    await create({ name: 'Cleaning (deep)', prices: { ALL: 4000, EUR: 35 }, active: false });

    expect(await names('?_sort=name&_order=asc')).toEqual(['Cleaning (deep)', 'Composite filling', 'crown']);
    expect(await names('?q=mbush')).toEqual(['Composite filling']);
    expect(await names('?q=(deep')).toEqual(['Cleaning (deep)']);
    expect(await names('?q=.*')).toEqual([]);
    expect(await names('?active=false')).toEqual(['Cleaning (deep)']);
    expect(await names('?category=Restorative&category=Prosthetics&_sort=name')).toEqual(['Composite filling', 'crown']);
    expect(await names('?prices.ALL_gte=4500&prices.ALL_lte=6000')).toEqual(['Composite filling']);
    expect(await names('?name_like=CRO')).toEqual(['crown']);
    expect(await names('?name_ne=crown&_sort=prices.EUR&_order=desc')).toEqual(['Composite filling', 'Cleaning (deep)']);

    const page = await send('GET', '/services?_sort=name&_page=2&_limit=2');
    expect(page.json()).toHaveLength(1);
    expect(page.headers['x-total-count']).toBe('3');
  });

  it.each(['?passwordHash=x', '?_sort=_id', '?active=yes', '?_page=0', '?name[$ne]=x', '?constructor=x'])(
    'refuses the list query %s',
    async (query) => {
      expect((await send('GET', `/services${query}`)).statusCode).toBe(400);
    },
  );

  it('imports the mock data once, without bringing back what was deleted', async () => {
    const data = {
      clinic: { ...DEFAULT_CLINIC, name: 'From the mock', updatedAt: '2026-01-01T00:00:00Z' },
      services: [{ id: 's_fill', ...filling, translations: { en: null, it: null, sq: null }, active: true }],
    };
    const run = (): Promise<unknown> => importMockData(data, repositories.clinic, repositories.services);

    expect(await run()).toEqual({ clinic: true, services: 1 });
    const [imported] = (await send('GET', '/services')).json();
    await send('DELETE', `/services/${imported.id}`);
    expect(await run()).toEqual({ clinic: false, services: 0 });
    expect((await send('GET', '/clinic')).json().name).toBe('From the mock');
  });
});
