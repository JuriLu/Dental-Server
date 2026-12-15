import type { FastifyInstance } from 'fastify';

import {
  APPOINTMENT_STATUSES,
  type Appointment,
  type AppointmentBody,
  assertEndsAfterStart,
  type FullAppointmentBody,
  toAppointment,
  toAppointmentChanges,
} from '../appointments/appointment';
import type { StoredRecord } from '../database/record-repository';
import type { Repositories } from '../database/repositories';
import { InvalidFieldsError } from '../http/invalid-fields-error';
import type { JsonSchema } from '../http/json-schema';
import { type ListRules, parseListQuery } from '../http/list-query';
import { notFound } from '../http/not-found';
import { takeRelated } from '../http/related';
import type { IdParams, QueryParams } from '../http/types';
import type { Patient } from '../patients/patient';

export const APPOINTMENT_LIST_RULES: ListRules = {
  fields: { patientId: 'string', status: 'string', start: 'date', end: 'date', createdAt: 'date', updatedAt: 'date' },
  search: ['reasons.label', 'notes'],
};

const dateTime: JsonSchema = { type: 'string', format: 'date-time' };

const properties: Record<string, JsonSchema> = {
  patientId: { type: 'string', maxLength: 100, pattern: '\\S' },
  start: dateTime,
  end: dateTime,
  status: { type: 'string', enum: APPOINTMENT_STATUSES },
  reasons: {
    type: 'array',
    minItems: 1,
    maxItems: 50,
    items: {
      type: 'object',
      required: ['label'],
      additionalProperties: false,
      properties: {
        serviceId: { type: 'string', maxLength: 100, nullable: true },
        label: { type: 'string', maxLength: 200, pattern: '\\S' },
      },
    },
  },
  notes: { type: 'string', maxLength: 10_000, nullable: true },
};

const patchBody: JsonSchema = { type: 'object', additionalProperties: false, properties };
const fullBody: JsonSchema = { ...patchBody, required: ['patientId', 'start', 'end', 'reasons'] };

type WithPatient = StoredRecord<Appointment> & { patient?: StoredRecord<Patient> | undefined };

export function registerAppointmentRoutes(app: FastifyInstance, { appointments, patients }: Repositories): void {
  const withPatients = async (items: StoredRecord<Appointment>[]): Promise<WithPatient[]> => {
    const found = await patients.findByIds(items.map((a) => a.patientId));
    const byId = new Map(found.map((p) => [p.id, p]));
    return items.map((a) => ({ ...a, patient: byId.get(a.patientId) }));
  };

  const assertPatientExists = async (patientId: string): Promise<void> => {
    if (!(await patients.findById(patientId))) {
      throw new InvalidFieldsError({ patientId: 'Patient does not exist.' });
    }
  };

  const prepare = async (body: FullAppointmentBody): Promise<Appointment> => {
    const appointment = toAppointment(body);
    assertEndsAfterStart(appointment);
    await assertPatientExists(appointment.patientId);
    return appointment;
  };

  app.get<{ Querystring: QueryParams }>('/appointments', async (request, reply) => {
    const { related, rest } = takeRelated(request.query, '_expand', ['patient']);
    const query = parseListQuery(rest, APPOINTMENT_LIST_RULES);
    const { items, total } = await appointments.list(query);
    if (query.paginated) reply.header('x-total-count', total);
    return related.has('patient') ? withPatients(items) : items;
  });

  app.get<{ Params: IdParams; Querystring: QueryParams }>('/appointments/:id', async (request, reply) => {
    const { related } = takeRelated(request.query, '_expand', ['patient']);
    const found = await appointments.findById(request.params.id);
    if (!found) return notFound(reply, 'Appointment');
    return related.has('patient') ? (await withPatients([found]))[0] : found;
  });

  app.post<{ Body: FullAppointmentBody }>('/appointments', { schema: { body: fullBody } }, async (request, reply) => {
    return reply.status(201).send(await appointments.create(await prepare(request.body)));
  });

  app.put<{ Params: IdParams; Body: FullAppointmentBody }>(
    '/appointments/:id',
    { schema: { body: fullBody } },
    async (request, reply) => {
      const appointment = await prepare(request.body);
      return (await appointments.update(request.params.id, appointment)) ?? notFound(reply, 'Appointment');
    },
  );

  app.patch<{ Params: IdParams; Body: AppointmentBody }>(
    '/appointments/:id',
    { schema: { body: patchBody } },
    async (request, reply) => {
      const existing = await appointments.findById(request.params.id);
      if (!existing) return notFound(reply, 'Appointment');
      const changes = toAppointmentChanges(request.body);
      assertEndsAfterStart({ ...existing, ...changes });
      if (changes.patientId) await assertPatientExists(changes.patientId);
      return (await appointments.update(existing.id, changes)) ?? notFound(reply, 'Appointment');
    },
  );

  app.delete<{ Params: IdParams }>('/appointments/:id', async (request, reply) => {
    return (await appointments.remove(request.params.id)) ? {} : notFound(reply, 'Appointment');
  });
}
