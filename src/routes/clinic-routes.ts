import type { FastifyInstance } from 'fastify';

import { type Clinic, type ClinicBody, DEFAULT_CLINIC, patchClinic, replaceClinic } from '../clinic/clinic';
import type { ClinicRepository, StoredClinic } from '../clinic/clinic-repository';
import type { InvoiceNumbering } from '../invoices/invoice-numbering';
import type { JsonSchema } from '../http/json-schema';
import { CURRENCIES } from '../price-list/service';

const text = (maxLength: number): JsonSchema => ({ type: 'string', maxLength });
const optional = (maxLength: number): JsonSchema => ({ type: 'string', maxLength, nullable: true });
/** A data URL or link. The 2 MB body limit is the real ceiling. */
const image: JsonSchema = { type: 'string', nullable: true };
const notBlank: JsonSchema = { type: 'string', maxLength: 200, pattern: '\\S' };
const time: JsonSchema = { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' };

const properties: Record<string, JsonSchema> = {
  name: notBlank,
  logoUrl: image,
  phone: text(50),
  email: optional(254),
  address: optional(300),
  city: optional(100),
  country: text(100),
  taxId: optional(50),
  defaultCurrency: { type: 'string', enum: CURRENCIES },
  defaultAppointmentMinutes: { type: 'integer', minimum: 1, maximum: 1440 },
  workingHours: { type: 'object', additionalProperties: false, properties: { start: time, end: time } },
  dentist: {
    type: 'object',
    additionalProperties: false,
    properties: {
      firstName: text(100),
      lastName: text(100),
      displayName: text(200),
      licenseNo: optional(100),
      degree: optional(100),
      signatureUrl: image,
    },
  },
  invoice: {
    type: 'object',
    additionalProperties: false,
    required: ['prefix', 'nextNumber', 'validityDays'],
    properties: {
      prefix: notBlank,
      nextNumber: { type: 'integer', minimum: 1 },
      validityDays: { type: 'integer', minimum: 0, maximum: 3650 },
      bankDetails: optional(500),
      footerNote: optional(1000),
    },
  },
};

const patchBody: JsonSchema = { type: 'object', additionalProperties: false, properties };
const putBody: JsonSchema = { ...patchBody, required: ['name'] };

export function registerClinicRoutes(app: FastifyInstance, clinics: ClinicRepository, numbering: InvoiceNumbering): void {
  const stored = async (): Promise<StoredClinic> => (await clinics.find()) ?? { ...DEFAULT_CLINIC, updatedAt: new Date(0) };

  /** The number shown is the one the next invoice will get, which can be ahead of what was last saved. */
  const withNextNumber = async (clinic: StoredClinic): Promise<StoredClinic> => ({
    ...clinic,
    invoice: { ...clinic.invoice, nextNumber: await numbering.peek() },
  });

  const current = async (): Promise<StoredClinic> => withNextNumber(await stored());

  const change = async (body: ClinicBody, apply: (now: Clinic, body: ClinicBody) => Clinic): Promise<StoredClinic> => {
    const { updatedAt: _updatedAt, ...now } = await current();
    const saved = await clinics.save(apply(now, body));
    // Raises the numbering if the owner chose a higher start; a stale form cannot lower it.
    await numbering.raiseTo(saved.invoice.nextNumber);
    return withNextNumber(saved);
  };

  app.get('/clinic', async () => current());
  app.put<{ Body: ClinicBody }>('/clinic', { schema: { body: putBody } }, async (request) =>
    change(request.body, replaceClinic),
  );
  app.patch<{ Body: ClinicBody }>('/clinic', { schema: { body: patchBody } }, async (request) =>
    change(request.body, patchClinic),
  );
}
