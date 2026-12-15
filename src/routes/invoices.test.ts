import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import { loadConfig } from '../config/app-config';
import { MongoDatabase } from '../database/mongo-database';
import { createRepositories, type Repositories } from '../database/repositories';
import { saveAdmin } from '../users/save-admin';

const STARTUP_TIMEOUT_MS = 300_000;
const config = loadConfig({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://unused' });
const credentials = { email: 'owner@example.test', password: 'correct horse battery' };
const arta = { firstName: 'Arta', lastName: 'Hoxha', phone: '+355 69 111 0001' };
// 22:30 UTC on 15 June is already 00:30 on 16 June in Tirana (UTC+2).
const NOW = new Date('2035-06-15T22:30:00Z');
const filling = { description: 'Composite filling', tooth: '36', qty: 2, unitPrice: 50.5, discount: 1 };

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

describe('invoices', () => {
  let server: MongoMemoryServer;
  let database: MongoDatabase;
  let repositories: Repositories;
  let app: FastifyInstance;
  let authorization: string;

  const send = (method: Method, url: string, payload?: object): Promise<LightMyRequestResponse> =>
    app.inject({ method, url: `/api${url}`, headers: { authorization }, ...(payload && { payload }) });
  const addPatient = async (patient: object = arta): Promise<string> => (await send('POST', '/patients', patient)).json().id;
  const invoiceFor = (patientId: string, extra: object = {}): object => ({ patientId, items: [filling], ...extra });
  const issue = async (patientId: string, extra: object = {}): Promise<{ id: string; number: string }> =>
    (await send('POST', '/invoices', invoiceFor(patientId, extra))).json();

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

  it('requires a login', async () => {
    expect((await app.inject('/api/invoices')).statusCode).toBe(401);
  });

  it('creates an invoice with number, defaults, totals and snapshots from the server', async () => {
    await send('PATCH', '/clinic', { name: 'Clinic A', phone: '123', dentist: { displayName: 'Dr. Juri', signatureUrl: 'sig' } });
    const patientId = await addPatient();
    const response = await send('POST', '/invoices', invoiceFor(patientId));
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      number: 'PF-2035-0001',
      patientId,
      currency: 'ALL',
      issueDate: '2035-06-16', // the clinic's day, not UTC's
      validUntil: '2035-07-16',
      status: 'issued',
      paymentMethod: 'cash',
      showDueDate: false,
      language: null,
      duplicateOf: null,
      items: [{ ...filling, serviceId: null, lineTotal: 99 }],
      subtotal: 101,
      discountTotal: 2,
      total: 99,
      patientSnapshot: { code: 'P-0001', firstName: 'Arta', email: null },
      clinicSnapshot: { name: 'Clinic A', dentistName: 'Dr. Juri', dentistSignatureUrl: 'sig' },
    });
  });

  it('ignores the amounts a client sends, and refuses unknown fields', async () => {
    const patientId = await addPatient();
    const refused = await send('POST', '/invoices', invoiceFor(patientId, { total: 1 }));
    expect(refused.json().fields).toEqual({ total: 'Unknown field.' });
    const lines = await send('POST', '/invoices', invoiceFor(patientId, { items: [{ ...filling, lineTotal: 1 }] }));
    expect(lines.statusCode).toBe(400);
  });

  it.each([
    [{ items: [] }, 'items'],
    [{ items: [{ ...filling, qty: 0, discount: 0 }] }, 'items[0].qty'],
    [{ items: [{ ...filling, discount: 500 }] }, 'items[0].discount'],
    [{ items: [{ ...filling, unitPrice: -1 }] }, 'items[0].unitPrice'],
    [{ currency: 'USD' }, 'currency'],
    [{ issueDate: '2035-02-30' }, 'issueDate'],
    [{ issueDate: '2035-06-15', validUntil: '2035-06-14' }, 'validUntil'],
    [{ patientId: 'nobody' }, 'patientId'],
    [{ duplicateOf: 'nothing' }, 'duplicateOf'],
  ])('refuses %j', async (extra, field) => {
    const patientId = await addPatient();
    const before = await repositories.counters.current('invoices');
    const response = await send('POST', '/invoices', { ...invoiceFor(patientId), ...extra });
    expect(response.statusCode).toBe(400);
    expect(Object.keys(response.json().fields)).toEqual([field]);
    // A refused invoice does not use up a number.
    expect(await repositories.counters.current('invoices')).toBe(before);
  });

  it('numbers invoices one by one, also at once, and never reuses a number', async () => {
    const patientId = await addPatient();
    const made = await Promise.all(Array.from({ length: 5 }, () => issue(patientId)));
    expect(made.map((i) => i.number).sort()).toEqual([1, 2, 3, 4, 5].map((n) => `PF-2035-000${n}`));
    await send('DELETE', `/invoices/${made.find((i) => i.number.endsWith('5'))?.id}`);
    expect((await issue(patientId)).number).toBe('PF-2035-0006');
  });

  it('starts at the number the owner chose, and a stale clinic form cannot move it back', async () => {
    const patientId = await addPatient();
    const clinic = (await send('GET', '/clinic')).json();
    await send('PATCH', '/clinic', { invoice: { ...clinic.invoice, prefix: 'MD', nextNumber: 40 } });
    expect((await issue(patientId)).number).toBe('MD-2035-0040');

    // A form opened before that invoice still says 40.
    const saved = await send('PUT', '/clinic', { name: 'Clinic', invoice: { ...clinic.invoice, prefix: 'MD', nextNumber: 40 } });
    expect(saved.json().invoice.nextNumber).toBe(41);
    expect((await send('GET', '/clinic')).json().invoice.nextNumber).toBe(41);
    expect((await issue(patientId)).number).toBe('MD-2035-0041');
  });

  it('keeps number, clinic snapshot and original through changes, and recomputes the totals', async () => {
    const patientId = await addPatient();
    const { id, number } = await issue(patientId);
    await send('PATCH', '/clinic', { name: 'Renamed' });

    const replaced = await send('PUT', `/invoices/${id}`, invoiceFor(patientId, { items: [{ description: 'Crown', qty: 1, unitPrice: 300 }], notes: ' hi ' }));
    expect(replaced.json()).toMatchObject({
      number,
      total: 300,
      discountTotal: 0,
      notes: 'hi',
      issueDate: '2035-06-16', // left out, so unchanged
      status: 'issued',
      clinicSnapshot: { name: 'Saranda Dental Center' },
    });

    const patched = await send('PATCH', `/invoices/${id}`, { status: 'accepted' });
    expect(patched.json()).toMatchObject({ status: 'accepted', total: 300, number });
    expect((await send('PATCH', `/invoices/${id}`, { items: [{ description: 'X', qty: 2, unitPrice: 5 }] })).json().total).toBe(10);
  });

  it('keeps the amounts of an invoice saved with whole-line discounts when its status changes', async () => {
    const { id } = await issue(await addPatient());
    const item = { serviceId: null, description: 'Cleaning', tooth: null, qty: 3, unitPrice: 4000, discount: 2000, lineTotal: 10000 };
    await repositories.invoices.update(id, { items: [item], subtotal: 12000, discountTotal: 2000, total: 10000 });

    const shown = { items: [{ discount: 666.67, lineTotal: 10000 }], discountTotal: 2000, total: 10000 };
    expect((await send('GET', `/invoices/${id}`)).json()).toMatchObject(shown);
    expect((await send('PATCH', `/invoices/${id}`, { status: 'accepted' })).json()).toMatchObject({ ...shown, status: 'accepted' });
    expect((await send('GET', `/invoices/${id}`)).json()).toMatchObject(shown);
  });

  it('remembers the visit an invoice was made from, and finds it by that visit', async () => {
    const patientId = await addPatient();
    const visit = {
      patientId,
      start: '2035-06-15T12:00:00Z',
      end: '2035-06-15T12:30:00Z',
      reasons: [{ serviceId: null, label: 'Check-up' }],
    };
    const appointmentId = (await send('POST', '/appointments', visit)).json().id;
    const made = await issue(patientId, { appointmentId });
    await issue(patientId);

    expect((await send('GET', `/invoices/${made.id}`)).json().appointmentId).toBe(appointmentId);
    const found = (await send('GET', `/invoices?appointmentId=${appointmentId}`)).json();
    expect(found.map((i: { id: string }) => i.id)).toEqual([made.id]);
    // It is set when creating, and never moved afterwards.
    const patched = await send('PATCH', `/invoices/${made.id}`, { appointmentId: 'other', status: 'accepted' });
    expect(patched.json()).toMatchObject({ appointmentId, status: 'accepted' });
    expect((await send('PUT', `/invoices/${made.id}`, invoiceFor(patientId, { appointmentId: 'other' }))).json().appointmentId).toBe(appointmentId);
  });

  it('refuses an invoice for a visit that does not exist', async () => {
    const response = await send('POST', '/invoices', invoiceFor(await addPatient(), { appointmentId: 'nothing' }));
    expect(response.statusCode).toBe(400);
    expect(Object.keys(response.json().fields)).toEqual(['appointmentId']);
  });

  it('refreshes the patient snapshot only when the invoice moves to another patient', async () => {
    const first = await addPatient();
    const second = await addPatient({ ...arta, firstName: 'Marco', lastName: 'Rossi' });
    const { id } = await issue(first);
    await send('PATCH', `/patients/${first}`, { firstName: 'Changed' });
    expect((await send('PATCH', `/invoices/${id}`, { status: 'accepted' })).json().patientSnapshot.firstName).toBe('Arta');
    const moved = await send('PATCH', `/invoices/${id}`, { patientId: second });
    expect(moved.json()).toMatchObject({ patientId: second, patientSnapshot: { code: 'P-0002', firstName: 'Marco' } });
  });

  it('makes an unsigned duplicate that points to the first pro-forma of its family', async () => {
    await send('PATCH', '/clinic', { dentist: { signatureUrl: 'sig' } });
    const patientId = await addPatient();
    const original = await issue(patientId);
    const copy = (await send('POST', '/invoices', invoiceFor(patientId, { duplicateOf: original.id }))).json();
    const copyOfCopy = (await send('POST', '/invoices', invoiceFor(patientId, { duplicateOf: copy.id }))).json();
    expect(copy).toMatchObject({ duplicateOf: original.id, clinicSnapshot: { dentistSignatureUrl: null } });
    expect(copyOfCopy.duplicateOf).toBe(original.id);
    expect((await send('GET', `/invoices/${original.id}`)).json().clinicSnapshot.dentistSignatureUrl).toBe('sig');
    // It is set on create only.
    expect((await send('PATCH', `/invoices/${copy.id}`, { duplicateOf: null })).json().duplicateOf).toBe(original.id);
  });

  it('lists, searches, filters and pages invoices, and lists those of a patient', async () => {
    const first = await addPatient();
    const second = await addPatient({ ...arta, firstName: 'Marco', lastName: 'Rossi' });
    await issue(first, { issueDate: '2035-01-10', currency: 'EUR' });
    await issue(second, { issueDate: '2035-03-10', status: 'draft' });
    await issue(second, { issueDate: '2035-05-10' });

    const numbers = async (url: string): Promise<string[]> => (await send('GET', url)).json().map((i: { number: string }) => i.number);
    expect(await numbers('/invoices?_sort=number&_order=desc')).toEqual(['PF-2035-0003', 'PF-2035-0002', 'PF-2035-0001']);
    expect(await numbers('/invoices?q=ross&_sort=number')).toEqual(['PF-2035-0002', 'PF-2035-0003']);
    expect(await numbers('/invoices?status=draft')).toEqual(['PF-2035-0002']);
    expect(await numbers('/invoices?currency=EUR')).toEqual(['PF-2035-0001']);
    expect(await numbers('/invoices?issueDate_gte=2035-02-01&issueDate_lte=2035-04-01')).toEqual(['PF-2035-0002']);
    expect(await numbers(`/invoices?patientId=${second}&_sort=issueDate&_order=desc`)).toEqual(['PF-2035-0003', 'PF-2035-0002']);
    expect(await numbers(`/patients/${second}/invoices?_sort=issueDate&_order=asc`)).toEqual(['PF-2035-0002', 'PF-2035-0003']);
    const page = await send('GET', '/invoices?_page=2&_limit=2&_sort=number');
    expect(page.json()).toHaveLength(1);
    expect(page.headers['x-total-count']).toBe('3');
    expect((await send('GET', `/patients/${second}?_embed=invoices`)).json().invoices).toHaveLength(2);
  });

  it('deletes into the trash and answers 404 for what does not exist', async () => {
    const patientId = await addPatient();
    const { id } = await issue(patientId);
    expect((await send('DELETE', `/invoices/${id}`)).statusCode).toBe(200);
    expect((await send('GET', `/invoices/${id}`)).statusCode).toBe(404);
    expect(await database.db.collection('trash').countDocuments({ collection: 'invoices' })).toBe(1);
    // With no invoice left, the patient can be deleted.
    expect((await send('DELETE', `/patients/${patientId}`)).statusCode).toBe(200);
    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE'] as const) {
      const response = await send(method, '/invoices/nothing', method === 'PUT' ? invoiceFor(patientId) : method === 'PATCH' ? {} : undefined);
      expect(response.statusCode).toBe(404);
    }
  });
});
