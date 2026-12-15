import type { FastifyInstance } from 'fastify';

import { type Clinic, DEFAULT_CLINIC } from '../clinic/clinic';
import type { ClinicRepository } from '../clinic/clinic-repository';
import type { StoredRecord } from '../database/record-repository';
import type { Repositories } from '../database/repositories';
import { InvalidFieldsError } from '../http/invalid-fields-error';
import type { JsonSchema } from '../http/json-schema';
import { type ListRules, parseListQuery } from '../http/list-query';
import { notFound } from '../http/not-found';
import type { IdParams, QueryParams } from '../http/types';
import {
  addDays,
  completeInvoice,
  type FullInvoiceBody,
  formatInvoiceNumber,
  INVOICE_STATUSES,
  type Invoice,
  type InvoiceBody,
  PAYMENT_METHODS,
  type PricedItems,
  snapshotClinic,
  snapshotPatient,
} from '../invoices/invoice';
import type { InvoiceNumbering } from '../invoices/invoice-numbering';
import type { Patient } from '../patients/patient';
import { CURRENCIES } from '../price-list/service';
import { LANGUAGES } from '../users/user';
import { clinicDate } from '../time/clinic-time';

export const INVOICE_LIST_RULES: ListRules = {
  fields: {
    number: 'string',
    patientId: 'string',
    appointmentId: 'string',
    status: 'string',
    currency: 'string',
    issueDate: 'string',
    validUntil: 'string',
    total: 'number',
    createdAt: 'date',
    updatedAt: 'date',
  },
  search: ['number', 'patientSnapshot.code', 'patientSnapshot.firstName', 'patientSnapshot.lastName', 'items.description'],
};

const optional = (maxLength: number): JsonSchema => ({ type: 'string', maxLength, nullable: true });
const amount = (maximum: number): JsonSchema => ({ type: 'number', minimum: 0, maximum });

const itemSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['description', 'qty', 'unitPrice'],
  properties: {
    serviceId: optional(100),
    description: { type: 'string', maxLength: 500, pattern: '\\S' },
    tooth: optional(100),
    qty: amount(100_000),
    unitPrice: amount(1_000_000_000),
    discount: amount(1_000_000_000),
  },
};

const properties: Record<string, JsonSchema> = {
  patientId: { type: 'string', maxLength: 100, pattern: '\\S' },
  currency: { type: 'string', enum: CURRENCIES },
  issueDate: { type: 'string', format: 'date' },
  validUntil: { type: 'string', format: 'date' },
  status: { type: 'string', enum: INVOICE_STATUSES },
  notes: optional(10_000),
  language: { type: 'string', nullable: true, enum: [...LANGUAGES, null] },
  paymentMethod: { type: 'string', enum: PAYMENT_METHODS },
  showDueDate: { type: 'boolean' },
  duplicateOf: optional(100),
  appointmentId: optional(100),
  items: { type: 'array', minItems: 1, maxItems: 200, items: itemSchema },
};

const patchBody: JsonSchema = { type: 'object', additionalProperties: false, properties };
const fullBody: JsonSchema = { ...patchBody, required: ['patientId', 'items'] };

export function registerInvoiceRoutes(
  app: FastifyInstance,
  { invoices, patients, appointments }: Repositories,
  clinics: ClinicRepository,
  numbering: InvoiceNumbering,
  clock: () => Date,
): void {
  const findPatient = async (patientId: string): Promise<StoredRecord<Patient>> => {
    const patient = await patients.findById(patientId);
    if (!patient) throw new InvalidFieldsError({ patientId: 'Patient does not exist.' });
    return patient;
  };

  const currentClinic = async (): Promise<Clinic> => {
    const saved = await clinics.find();
    if (!saved) return DEFAULT_CLINIC;
    const { updatedAt: _updatedAt, ...clinic } = saved;
    return clinic;
  };

  /** A duplicate always points at the first pro-forma of its family. */
  const findOriginal = async (duplicateOf: string): Promise<StoredRecord<Invoice>> => {
    const source = await invoices.findById(duplicateOf);
    if (!source) throw new InvalidFieldsError({ duplicateOf: 'Invoice does not exist.' });
    return (source.duplicateOf && (await invoices.findById(source.duplicateOf))) || source;
  };

  /** `number`, `clinicSnapshot` and `duplicateOf` never change; the patient snapshot follows a change of patient. */
  const revise = async (
    existing: StoredRecord<Invoice>,
    body: FullInvoiceBody,
    amounts: Partial<PricedItems> = {},
  ): Promise<StoredRecord<Invoice> | null> => {
    const fields = { ...completeInvoice(body, existing), ...amounts };
    const patient = await findPatient(fields.patientId);
    const patientSnapshot = fields.patientId === existing.patientId ? existing.patientSnapshot : snapshotPatient(patient);
    return invoices.update(existing.id, { ...fields, patientSnapshot });
  };

  app.get<{ Querystring: QueryParams }>('/invoices', async (request, reply) => {
    const query = parseListQuery(request.query, INVOICE_LIST_RULES);
    const { items, total } = await invoices.list(query);
    if (query.paginated) reply.header('x-total-count', total);
    return items;
  });

  app.get<{ Params: IdParams }>('/invoices/:id', async (request, reply) => {
    return (await invoices.findById(request.params.id)) ?? notFound(reply, 'Invoice');
  });

  app.post<{ Body: FullInvoiceBody }>('/invoices', { schema: { body: fullBody } }, async (request, reply) => {
    const body = request.body;
    const clinic = await currentClinic();
    const issueDate = body.issueDate ?? clinicDate(clock());
    const fields = completeInvoice(body, {
      currency: clinic.defaultCurrency,
      issueDate,
      validUntil: addDays(issueDate, clinic.invoice.validityDays),
      status: 'issued',
    });
    const patient = await findPatient(fields.patientId);
    if (body.appointmentId && !(await appointments.findById(body.appointmentId))) {
      throw new InvalidFieldsError({ appointmentId: 'Appointment does not exist.' });
    }
    const original = body.duplicateOf ? await findOriginal(body.duplicateOf) : null;

    // Last, so that a refused invoice does not use up a number.
    const number = formatInvoiceNumber(clinic.invoice.prefix, fields.issueDate, await numbering.take());
    const clinicSnapshot = snapshotClinic(clinic);
    const created = await invoices.create({
      ...fields,
      number,
      duplicateOf: original?.id ?? null,
      appointmentId: body.appointmentId ?? null,
      patientSnapshot: snapshotPatient(patient),
      // The signed one is the client's invoice; a duplicate is left unsigned.
      clinicSnapshot: original ? { ...clinicSnapshot, dentistSignatureUrl: null } : clinicSnapshot,
    });
    return reply.status(201).send(created);
  });

  app.put<{ Params: IdParams; Body: FullInvoiceBody }>('/invoices/:id', { schema: { body: fullBody } }, async (request, reply) => {
    const existing = await invoices.findById(request.params.id);
    if (!existing) return notFound(reply, 'Invoice');
    // What the body leaves out (currency, dates, status) stays as it was.
    return (await revise(existing, request.body)) ?? notFound(reply, 'Invoice');
  });

  app.patch<{ Params: IdParams; Body: InvoiceBody }>('/invoices/:id', { schema: { body: patchBody } }, async (request, reply) => {
    const existing = await invoices.findById(request.params.id);
    if (!existing) return notFound(reply, 'Invoice');
    const { duplicateOf: _duplicateOf, appointmentId: _appointmentId, ...changes } = request.body;
    if (!changes.items) {
      // The lines are not part of this change, so their amounts stay exactly as issued.
      const { items, subtotal, discountTotal, total } = existing;
      return (await revise(existing, { ...existing, ...changes, items }, { items, subtotal, discountTotal, total })) ?? notFound(reply, 'Invoice');
    }
    return (await revise(existing, { ...existing, ...changes })) ?? notFound(reply, 'Invoice');
  });

  app.delete<{ Params: IdParams }>('/invoices/:id', async (request, reply) => {
    return (await invoices.remove(request.params.id)) ? {} : notFound(reply, 'Invoice');
  });
}
