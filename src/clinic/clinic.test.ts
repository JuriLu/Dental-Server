import { describe, expect, it } from 'vitest';

import { type Clinic, DEFAULT_CLINIC, patchClinic, replaceClinic } from './clinic';

const current: Clinic = {
  ...DEFAULT_CLINIC,
  name: 'Old name',
  phone: '123',
  workingHours: { start: '09:00', end: '17:00' },
  invoice: { ...DEFAULT_CLINIC.invoice, prefix: 'INV', nextNumber: 42 },
};

describe('replaceClinic', () => {
  it('replaces the profile, with defaults for what the body leaves out', () => {
    const replaced = replaceClinic(current, { name: 'New name', workingHours: { start: '10:00' } });
    expect(replaced.name).toBe('New name');
    expect(replaced.phone).toBe(DEFAULT_CLINIC.phone);
    expect(replaced.workingHours).toEqual({ start: '10:00', end: DEFAULT_CLINIC.workingHours.end });
  });

  it('keeps the current invoice settings when the body has none, so numbers are not repeated', () => {
    expect(replaceClinic(current, { name: 'N' }).invoice).toEqual(current.invoice);
  });

  it('uses the invoice settings that were sent', () => {
    const { invoice } = replaceClinic(current, { name: 'N', invoice: { prefix: 'X', nextNumber: 7, validityDays: 10 } });
    expect(invoice).toEqual({ ...DEFAULT_CLINIC.invoice, prefix: 'X', nextNumber: 7, validityDays: 10 });
  });
});

describe('patchClinic', () => {
  it('changes only the top-level fields that were sent', () => {
    const patched = patchClinic(current, { city: 'Sarandë' });
    expect(patched).toEqual({ ...current, city: 'Sarandë' });
  });

  it('replaces a nested object that was sent, filling its gaps with defaults', () => {
    const patched = patchClinic(current, { workingHours: { start: '07:00' } });
    expect(patched.workingHours).toEqual({ start: '07:00', end: DEFAULT_CLINIC.workingHours.end });
  });
});
