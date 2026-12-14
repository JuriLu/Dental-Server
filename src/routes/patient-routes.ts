import type { FastifyInstance } from 'fastify';

import type { Repositories } from '../database/repositories';
import { type ListRules, parseListQuery } from '../http/list-query';
import { notFound } from '../http/not-found';
import { takeRelated } from '../http/related';
import { GENDERS, type PatientBody, PATIENT_STATUSES, type PatientInput, toPatient } from '../patients/patient';
import { APPOINTMENT_LIST_RULES } from './appointment-routes';

const PATIENT_LIST_RULES: ListRules = {
  fields: {
    code: 'string',
    firstName: 'string',
    lastName: 'string',
    phone: 'string',
    email: 'string',
    city: 'string',
    gender: 'string',
    source: 'string',
    status: 'string',
    birthDate: 'string',
    createdAt: 'date',
    updatedAt: 'date',
  },
  // Not the photo: its base64 text would match almost anything.
  search: [
    'code',
    'firstName',
    'lastName',
    'phone',
    'email',
    'address',
    'city',
    'idNumber',
    'profession',
    'source',
    'notes',
    'medicalNotes',
    'allergies.details',
  ],
};

const INVOICE_LIST_RULES: ListRules = {
  fields: { number: 'string', issueDate: 'string', status: 'string', createdAt: 'date', updatedAt: 'date' },
  search: ['number'],
};

const required = { type: 'string', maxLength: 100, pattern: '\\S' };
const optional = (maxLength: number): object => ({ type: 'string', maxLength, nullable: true });

const properties = {
  firstName: required,
  lastName: required,
  phone: { ...required, maxLength: 50 },
  gender: { type: 'string', nullable: true, enum: [...GENDERS, null] },
  birthDate: { type: 'string', nullable: true, format: 'date' },
  email: { ...optional(254), pattern: '^(\\S+@\\S+\\.\\S+)?$' },
  address: optional(300),
  city: optional(100),
  idNumber: optional(50),
  profession: optional(100),
  source: optional(100),
  photoUrl: { type: 'string', nullable: true },
  allergies: {
    type: 'object',
    additionalProperties: false,
    required: ['has'],
    properties: { has: { type: 'boolean' }, details: optional(1000) },
  },
  medicalNotes: optional(10_000),
  notes: optional(10_000),
  emergencyContact: {
    type: 'object',
    nullable: true,
    additionalProperties: false,
    properties: { name: { type: 'string', maxLength: 200 }, phone: { type: 'string', maxLength: 50 } },
  },
  status: { type: 'string', enum: PATIENT_STATUSES },
};

const patchBody = { type: 'object', additionalProperties: false, properties };
const fullBody = { ...patchBody, required: ['firstName', 'lastName', 'phone'] };

type FullBody = PatientBody & Pick<PatientInput, 'firstName' | 'lastName' | 'phone'>;
type ById = { id: string };
type AnyQuery = Record<string, unknown>;

export function registerPatientRoutes(
  app: FastifyInstance,
  { patients, appointments, invoices, counters }: Repositories,
): void {
  app.get<{ Querystring: AnyQuery }>('/patients', async (request, reply) => {
    const query = parseListQuery(request.query, PATIENT_LIST_RULES);
    const { items, total } = await patients.list(query);
    if (query.paginated) reply.header('x-total-count', total);
    return items;
  });

  app.get<{ Params: ById; Querystring: AnyQuery }>('/patients/:id', async (request, reply) => {
    const { related } = takeRelated(request.query, '_embed', ['appointments', 'invoices']);
    const patient = await patients.findById(request.params.id);
    if (!patient) return notFound(reply, 'Patient');
    const own = { patientId: patient.id };
    return {
      ...patient,
      ...(related.has('appointments') && { appointments: await appointments.findWhere(own) }),
      ...(related.has('invoices') && { invoices: await invoices.findWhere(own) }),
    };
  });

  app.get<{ Params: ById; Querystring: AnyQuery }>('/patients/:id/appointments', async (request) => {
    const query = parseListQuery(request.query, APPOINTMENT_LIST_RULES);
    const filter = { $and: [query.filter, { patientId: request.params.id }] };
    return (await appointments.list({ ...query, filter })).items;
  });

  app.get<{ Params: ById; Querystring: AnyQuery }>('/patients/:id/invoices', async (request) => {
    const query = parseListQuery(request.query, INVOICE_LIST_RULES);
    const filter = { $and: [query.filter, { patientId: request.params.id }] };
    return (await invoices.list({ ...query, filter })).items;
  });

  app.post<{ Body: FullBody }>('/patients', { schema: { body: fullBody } }, async (request, reply) => {
    const code = `P-${String(await counters.next('patients')).padStart(4, '0')}`;
    return reply.status(201).send(await patients.create({ ...toPatient(request.body), code }));
  });

  app.put<{ Params: ById; Body: FullBody }>('/patients/:id', { schema: { body: fullBody } }, async (request, reply) => {
    return (await patients.update(request.params.id, toPatient(request.body))) ?? notFound(reply, 'Patient');
  });

  app.patch<{ Params: ById; Body: PatientBody }>('/patients/:id', { schema: { body: patchBody } }, async (request, reply) => {
    return (await patients.update(request.params.id, request.body)) ?? notFound(reply, 'Patient');
  });

  app.delete<{ Params: ById }>('/patients/:id', async (request, reply) => {
    const own = { patientId: request.params.id };
    const [booked, billed] = await Promise.all([appointments.count(own), invoices.count(own)]);
    if (booked || billed) {
      const message = `Patient has ${booked} appointment(s) and ${billed} invoice(s). Set status to "inactive" instead.`;
      return reply.status(409).send({ error: 'Conflict', message });
    }
    return (await patients.remove(request.params.id)) ? {} : notFound(reply, 'Patient');
  });
}
