import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import { loadConfig } from '../config/app-config';
import { MongoDatabase } from '../database/mongo-database';
import { createRepositories, PATIENT_TRASH_DAYS, type Repositories } from '../database/repositories';
import { clinicDate, clinicDayRange } from '../time/clinic-time';
import { saveAdmin } from '../users/save-admin';

const STARTUP_TIMEOUT_MS = 300_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://unused' });
const credentials = { email: 'owner@example.test', password: 'correct horse battery' };
const arta = { firstName: 'Arta', lastName: 'Hoxha', phone: '+355 69 111 0001' };
// Far ahead, so the database does not expire the test's session by its own clock.
const NOW = new Date('2035-06-15T10:00:00Z');

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

describe('clinic time', () => {
  it('takes the day from the clinic, not from UTC', () => {
    expect(clinicDate(new Date('2035-06-15T22:30:00Z'))).toBe('2035-06-16');
    expect(clinicDayRange('2035-06-16').from.toISOString()).toBe('2035-06-15T22:00:00.000Z');
  });

  it.each([
    ['2035-03-25', 23],
    ['2035-10-28', 25],
  ])('knows that %s lasts %i hours', (date, hours) => {
    const { from, to } = clinicDayRange(date);
    expect((to.getTime() - from.getTime()) / 3_600_000).toBe(hours);
  });
});

describe('patients and appointments', () => {
  let server: MongoMemoryServer;
  let database: MongoDatabase;
  let repositories: Repositories;
  let app: FastifyInstance;
  let authorization: string;

  const send = (method: Method, url: string, payload?: object): Promise<LightMyRequestResponse> =>
    app.inject({ method, url: `/api${url}`, headers: { authorization }, ...(payload && { payload }) });
  const addPatient = async (patient: object = arta): Promise<string> => (await send('POST', '/patients', patient)).json().id;
  const visit = (patientId: string, start: string, end: string, extra: object = {}): object => ({
    patientId,
    start,
    end,
    reasons: [{ serviceId: null, label: ' Check-up ' }],
    ...extra,
  });
  const book = async (patientId: string, start: string, end: string, extra: object = {}): Promise<string> =>
    (await send('POST', '/appointments', visit(patientId, start, end, extra))).json().id;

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
    app = await buildApp({ config, database, ...repositories, clock: () => NOW });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: credentials });
    authorization = `Bearer ${login.json().token}`;
  });

  it.each(['/api/patients', '/api/appointments', '/api/dashboard'])('requires a login for %s', async (url) => {
    expect((await app.inject(url)).statusCode).toBe(401);
  });

  it('creates a patient with a code and defaults', async () => {
    const response = await send('POST', '/patients', arta);
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      ...arta,
      code: 'P-0001',
      status: 'active',
      allergies: { has: false, details: null },
      email: null,
    });
  });

  it('gives each patient its own code, also at once, and never reuses one', async () => {
    const codes = await Promise.all(Array.from({ length: 5 }, async () => (await send('POST', '/patients', arta)).json()));
    expect(codes.map((p) => p.code).sort()).toEqual(['P-0001', 'P-0002', 'P-0003', 'P-0004', 'P-0005']);
    const last = codes.find((p) => p.code === 'P-0005');
    await send('DELETE', `/patients/${last.id}`);
    expect((await send('POST', '/patients', arta)).json().code).toBe('P-0006');
  });

  it.each([
    [{ ...arta, firstName: ' ' }, 'firstName', 'Required.'],
    [{ ...arta, email: 'nope' }, 'email', 'Invalid email.'],
    [{ ...arta, birthDate: '1990-02-30' }, 'birthDate', expect.any(String)],
    [{ ...arta, code: 'P-9999' }, 'code', 'Unknown field.'],
  ])('refuses the patient %j', async (payload, field, message) => {
    const response = await send('POST', '/patients', payload);
    expect(response.statusCode).toBe(400);
    expect(response.json().fields).toEqual({ [field]: message });
  });

  it('keeps the code through changes, and searches and pages the list', async () => {
    const id = await addPatient();
    await addPatient({ ...arta, firstName: 'Marco', lastName: 'Rossi' });
    await send('PATCH', `/patients/${id}`, { status: 'inactive' });
    expect((await send('PUT', `/patients/${id}`, { ...arta, city: 'Sarandë' })).json()).toMatchObject({
      code: 'P-0001',
      city: 'Sarandë',
      status: 'active',
    });
    const page = await send('GET', '/patients?q=ross&status=active&_sort=lastName,firstName&_order=asc,asc&_page=1&_limit=20');
    expect(page.json().map((p: { lastName: string }) => p.lastName)).toEqual(['Rossi']);
    expect(page.headers['x-total-count']).toBe('1');
  });

  it('refuses to delete a patient who has an appointment or an invoice', async () => {
    const booked = await addPatient();
    await book(booked, '2035-06-15T12:00:00Z', '2035-06-15T12:30:00Z');
    const billed = await addPatient();
    await send('POST', '/invoices', { patientId: billed, items: [{ description: 'Check-up', qty: 1, unitPrice: 1000 }] });

    for (const id of [booked, billed]) {
      expect((await send('DELETE', `/patients/${id}`)).statusCode).toBe(409);
      expect((await send('GET', `/patients/${id}`)).statusCode).toBe(200);
    }
    expect((await send('GET', `/patients/${billed}/invoices?_sort=issueDate&_order=desc`)).json()).toHaveLength(1);
  });

  it('erases a deleted patient from the trash after 90 days, and nothing else', async () => {
    await database.db.admin().command({ setParameter: 1, ttlMonitorSleepSecs: 1 });
    const trash = database.db.collection<{ _id: string; collection: string; deletedAt: Date }>('trash');
    const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);
    await trash.insertMany([
      { _id: 'old-patient', collection: 'patients', deletedAt: daysAgo(PATIENT_TRASH_DAYS + 1) },
      { _id: 'recent-patient', collection: 'patients', deletedAt: daysAgo(PATIENT_TRASH_DAYS - 1) },
      { _id: 'old-service', collection: 'services', deletedAt: daysAgo(PATIENT_TRASH_DAYS + 1) },
    ]);

    await expect.poll(() => trash.countDocuments({ _id: 'old-patient' }), { timeout: 15_000, interval: 500 }).toBe(0);
    expect((await trash.find().toArray()).map((t) => t._id).sort()).toEqual(['old-service', 'recent-patient']);
  }, 30_000);

  it('books a visit, stores the times in UTC and expands the patient', async () => {
    const patientId = await addPatient();
    const id = await book(patientId, '2035-06-15T14:00:00+02:00', '2035-06-15T14:30:00+02:00');
    const found = (await send('GET', `/appointments/${id}?_expand=patient`)).json();
    expect(found).toMatchObject({
      start: '2035-06-15T12:00:00.000Z',
      status: 'scheduled',
      reasons: [{ serviceId: null, label: 'Check-up' }],
      patient: { code: 'P-0001' },
    });
  });

  it('lists a calendar range in order, as the app asks for it', async () => {
    const patientId = await addPatient();
    await book(patientId, '2035-06-16T08:00:00Z', '2035-06-16T08:30:00Z', { notes: 'second' });
    await book(patientId, '2035-06-15T08:00:00Z', '2035-06-15T08:30:00Z', { notes: 'first' });
    await book(patientId, '2035-07-01T08:00:00Z', '2035-07-01T08:30:00Z', { notes: 'outside' });

    const range = 'start_gte=2035-06-15T00:00:00.000Z&start_lte=2035-06-16T23:59:59.999Z';
    const response = await send('GET', `/appointments?${range}&_sort=start&_expand=patient`);
    expect(response.json().map((a: { notes: string }) => a.notes)).toEqual(['first', 'second']);
    expect((await send('GET', `/patients/${patientId}/appointments?_sort=start&_order=desc`)).json()).toHaveLength(3);
    expect((await send('GET', `/patients/${patientId}?_embed=appointments`)).json().appointments).toHaveLength(3);
  });

  it.each([
    [{ end: '2035-06-15T11:00:00Z' }, 'end'],
    [{ patientId: 'nobody' }, 'patientId'],
    [{ reasons: [] }, 'reasons'],
    [{ reasons: [{ label: ' ' }] }, 'reasons[0].label'],
    [{ start: 'tomorrow' }, 'start'],
  ])('refuses the appointment change %j', async (change, field) => {
    const patientId = await addPatient();
    const valid = visit(patientId, '2035-06-15T12:00:00Z', '2035-06-15T12:30:00Z');
    const id = (await send('POST', '/appointments', valid)).json().id;

    for (const response of [
      await send('POST', '/appointments', { ...valid, ...change }),
      await send('PATCH', `/appointments/${id}`, change),
    ]) {
      expect(response.statusCode).toBe(400);
      expect(Object.keys(response.json().fields)).toEqual([field]);
    }
  });

  it('changes the status and deletes a visit', async () => {
    const id = await book(await addPatient(), '2035-06-15T12:00:00Z', '2035-06-15T12:30:00Z');
    expect((await send('PATCH', `/appointments/${id}`, { status: 'completed' })).json().status).toBe('completed');
    expect((await send('DELETE', `/appointments/${id}`)).json()).toEqual({});
    expect((await send('GET', `/appointments/${id}`)).statusCode).toBe(404);
  });

  it("summarises the clinic's day", async () => {
    const patientId = await addPatient();
    await addPatient({ ...arta, status: 'inactive' });
    // 00:30 on the 15th in Tirane is still the 14th in UTC.
    await book(patientId, '2035-06-14T22:30:00Z', '2035-06-14T23:00:00Z', { status: 'completed' });
    await book(patientId, '2035-06-15T08:00:00Z', '2035-06-15T08:30:00Z'); // over, but still "scheduled"
    const next = await book(patientId, '2035-06-15T11:00:00Z', '2035-06-15T11:30:00Z');
    await book(patientId, '2035-06-16T08:00:00Z', '2035-06-16T08:30:00Z');

    const dashboard = (await send('GET', '/dashboard')).json();
    expect(dashboard).toMatchObject({
      date: '2035-06-15',
      appointments: { total: 3, scheduled: 2, completed: 1, confirmed: 0, cancelled: 0, no_show: 0 },
      nextAppointment: { id: next, patient: { code: 'P-0001' } },
      patients: { total: 2, active: 1 },
    });
    expect(dashboard.today).toHaveLength(3);
    expect(dashboard.upcoming).toHaveLength(2);
    expect(dashboard.nextAppointment.patient).not.toHaveProperty('medicalNotes');
    expect((await send('GET', '/dashboard?date=2035-06-16')).json().appointments.total).toBe(1);
    expect((await send('GET', '/dashboard?date=today')).statusCode).toBe(400);
  });
});
