import type { Clinic } from '../clinic/clinic';
import { InvalidFieldsError } from '../http/invalid-fields-error';
import type { Patient } from '../patients/patient';
import type { Currency } from '../price-list/service';
import type { Language } from '../users/user';

export type InvoiceStatus = 'draft' | 'issued' | 'accepted' | 'expired';
export const INVOICE_STATUSES: readonly InvoiceStatus[] = ['draft', 'issued', 'accepted', 'expired'];
export type PaymentMethod = 'cash' | 'bank';
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'bank'];

/** A line as the client sends it (`InvoiceItemInput` in openapi.yaml). */
export type InvoiceItemBody = {
  serviceId?: string | null;
  description: string;
  tooth?: string | null;
  qty: number;
  unitPrice: number;
  /** Off the price of one unit, in the invoice's currency. */
  discount?: number;
};

export type InvoiceItem = Required<Omit<InvoiceItemBody, 'discount'>> & { discount: number; lineTotal: number };

/** Patient data frozen when the invoice is made, so the PDF never changes afterwards. */
export type PatientSnapshot = Pick<Patient, 'code' | 'firstName' | 'lastName' | 'phone' | 'email' | 'address' | 'city' | 'idNumber'>;

/** Clinic data frozen when the invoice is made. */
export type ClinicSnapshot = {
  name: string;
  logoUrl: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  country: string;
  taxId: string | null;
  dentistName: string;
  dentistLicenseNo: string | null;
  dentistSignatureUrl: string | null;
  bankDetails: string | null;
  footerNote: string | null;
};

export type Invoice = {
  /** Assigned by the server and never changed. */
  number: string;
  patientId: string;
  currency: Currency;
  /** `YYYY-MM-DD`, at the clinic. */
  issueDate: string;
  validUntil: string;
  status: InvoiceStatus;
  notes: string | null;
  language: Language | null;
  paymentMethod: PaymentMethod;
  showDueDate: boolean;
  /** The first pro-forma of the family this is an unsigned duplicate of. */
  duplicateOf: string | null;
  /** The visit this was made from; set on create only. Absent on older invoices. */
  appointmentId?: string | null;
  items: InvoiceItem[];
  subtotal: number;
  discountTotal: number;
  total: number;
  patientSnapshot: PatientSnapshot;
  clinicSnapshot: ClinicSnapshot;
};

/** What a client may send (`InvoiceInput` in openapi.yaml). */
export type InvoiceBody = {
  patientId?: string;
  currency?: Currency;
  issueDate?: string;
  validUntil?: string;
  status?: InvoiceStatus;
  notes?: string | null;
  language?: Language | null;
  paymentMethod?: PaymentMethod;
  showDueDate?: boolean;
  duplicateOf?: string | null;
  appointmentId?: string | null;
  items?: InvoiceItemBody[];
};

export type FullInvoiceBody = InvoiceBody & Required<Pick<InvoiceBody, 'patientId' | 'items'>>;

/** The part of an invoice that the client's fields decide. */
export type InvoiceFields = Pick<
  Invoice,
  | 'patientId'
  | 'currency'
  | 'issueDate'
  | 'validUntil'
  | 'status'
  | 'notes'
  | 'language'
  | 'paymentMethod'
  | 'showDueDate'
  | 'items'
  | 'subtotal'
  | 'discountTotal'
  | 'total'
>;

/** What is used for what the client left out. */
export type InvoiceDefaults = Pick<InvoiceFields, 'currency' | 'issueDate' | 'validUntil' | 'status'>;

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** `date` plus `days`, both as `YYYY-MM-DD`. Plain calendar arithmetic, so no time zone or clock change matters. */
export function addDays(date: string, days: number): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** The lines and every amount that follows from them. */
export type PricedItems = Pick<InvoiceFields, 'items' | 'subtotal' | 'discountTotal' | 'total'>;

/** Checks the lines and works out every amount. Amounts are computed here; the client's are never trusted. */
export function priceItems(lines: readonly InvoiceItemBody[]): PricedItems {
  const problems: Record<string, string> = {};
  const items = lines.map((line, i): InvoiceItem => {
    const { qty, unitPrice, discount = 0 } = line;
    if (!(qty > 0)) problems[`items[${i}].qty`] = 'Must be > 0.';
    if (discount > unitPrice) problems[`items[${i}].discount`] = 'Must be between 0 and unitPrice.';
    return {
      serviceId: line.serviceId ?? null,
      description: line.description.trim(),
      tooth: line.tooth?.trim() || null,
      qty,
      unitPrice: round2(unitPrice),
      discount: round2(discount),
      lineTotal: round2(qty * (unitPrice - discount)),
    };
  });
  if (Object.keys(problems).length > 0) throw new InvalidFieldsError(problems);

  const subtotal = round2(items.reduce((sum, line) => sum + line.qty * line.unitPrice, 0));
  const discountTotal = round2(items.reduce((sum, line) => sum + line.qty * line.discount, 0));
  return { items, subtotal, discountTotal, total: round2(subtotal - discountTotal) };
}

/**
 * Reads an invoice saved when a discount was for the whole line: shows it per unit, with every total as it was.
 * Such a line is recognised by its own total, so an invoice already per unit comes back unchanged.
 */
export function withUnitDiscounts<T extends Pick<Invoice, 'items'>>(invoice: T): T {
  const items = invoice.items.map((item) => {
    const { qty, unitPrice, discount, lineTotal } = item;
    const wholeLine = discount > 0 && qty !== 1 && lineTotal === round2(qty * unitPrice - discount);
    return wholeLine ? { ...item, discount: round2(discount / qty) } : item;
  });
  return { ...invoice, items };
}

/** Fills in what the client left out, checks the dates and prices the lines. */
export function completeInvoice(body: FullInvoiceBody, defaults: InvoiceDefaults): InvoiceFields {
  const { currency = defaults.currency, issueDate = defaults.issueDate, status = defaults.status } = body;
  const validUntil = body.validUntil ?? defaults.validUntil;
  if (validUntil < issueDate) throw new InvalidFieldsError({ validUntil: 'Must be on/after issueDate.' });
  return {
    patientId: body.patientId,
    currency,
    issueDate,
    validUntil,
    status,
    notes: body.notes?.trim() || null,
    language: body.language ?? null,
    paymentMethod: body.paymentMethod ?? 'cash',
    showDueDate: body.showDueDate ?? false,
    ...priceItems(body.items),
  };
}

export function snapshotPatient(patient: Patient): PatientSnapshot {
  const { code, firstName, lastName, phone, email, address, city, idNumber } = patient;
  return { code, firstName, lastName, phone, email, address, city, idNumber };
}

export function snapshotClinic(clinic: Clinic): ClinicSnapshot {
  return {
    name: clinic.name,
    logoUrl: clinic.logoUrl,
    phone: clinic.phone,
    email: clinic.email,
    address: clinic.address,
    city: clinic.city,
    country: clinic.country,
    taxId: clinic.taxId,
    dentistName: clinic.dentist.displayName,
    dentistLicenseNo: clinic.dentist.licenseNo,
    dentistSignatureUrl: clinic.dentist.signatureUrl,
    bankDetails: clinic.invoice.bankDetails,
    footerNote: clinic.invoice.footerNote,
  };
}

/** `PF-2026-0003`: the year is the issue date's. */
export function formatInvoiceNumber(prefix: string, issueDate: string, sequence: number): string {
  return `${prefix}-${issueDate.slice(0, 4)}-${String(sequence).padStart(4, '0')}`;
}
