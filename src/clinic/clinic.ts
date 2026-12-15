import type { Currency } from '../price-list/service';

export type Clinic = {
  name: string;
  logoUrl: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  country: string;
  taxId: string | null;
  defaultCurrency: Currency;
  defaultAppointmentMinutes: number;
  workingHours: { start: string; end: string };
  dentist: {
    firstName: string;
    lastName: string;
    displayName: string;
    licenseNo: string | null;
    degree: string | null;
    signatureUrl: string | null;
  };
  invoice: {
    prefix: string;
    nextNumber: number;
    validityDays: number;
    bankDetails: string | null;
    footerNote: string | null;
  };
};

type Nested = 'workingHours' | 'dentist' | 'invoice';

/** What a client may send. Inside `invoice`, the schema requires the numbering settings. */
export type ClinicBody = Partial<Omit<Clinic, Nested>> & {
  workingHours?: Partial<Clinic['workingHours']>;
  dentist?: Partial<Clinic['dentist']>;
  invoice?: Partial<Clinic['invoice']>;
};

/** What the app sees before the profile has been filled in. */
export const DEFAULT_CLINIC: Clinic = {
  name: 'Saranda Dental Center',
  logoUrl: null,
  phone: '',
  email: null,
  address: null,
  city: null,
  country: 'Albania',
  taxId: null,
  defaultCurrency: 'ALL',
  defaultAppointmentMinutes: 30,
  workingHours: { start: '08:00', end: '20:00' },
  dentist: { firstName: '', lastName: '', displayName: '', licenseNo: null, degree: null, signatureUrl: null },
  invoice: { prefix: 'PF', nextNumber: 1, validityDays: 30, bankDetails: null, footerNote: null },
};

/**
 * `PUT`: the body replaces the profile, with defaults for what it leaves out. The exception is `invoice`:
 * leaving it out keeps the current one, because resetting `nextNumber` would repeat invoice numbers.
 */
export function replaceClinic(current: Clinic, body: ClinicBody): Clinic {
  return {
    ...DEFAULT_CLINIC,
    ...body,
    workingHours: { ...DEFAULT_CLINIC.workingHours, ...body.workingHours },
    dentist: { ...DEFAULT_CLINIC.dentist, ...body.dentist },
    invoice: { ...DEFAULT_CLINIC.invoice, ...(body.invoice ?? current.invoice) },
  };
}

/** `PATCH`: top-level fields are merged; a nested object that is sent replaces the old one. */
export function patchClinic(current: Clinic, body: ClinicBody): Clinic {
  return replaceClinic(current, { ...current, ...body });
}
