import { describe, expect, it } from 'vitest';

import { InvalidFieldsError } from '../http/invalid-fields-error';
import { assertEndsAfterStart, toAppointment, toAppointmentChanges } from './appointment';

const start = '2026-06-01T09:00:00.000Z';
const end = '2026-06-01T09:30:00.000Z';

describe('toAppointment', () => {
  it('turns times into dates and fills in the defaults', () => {
    expect(toAppointment({ patientId: 'p1', start, end, reasons: [{ label: 'Checkup' }] })).toEqual({
      patientId: 'p1',
      start: new Date(start),
      end: new Date(end),
      status: 'scheduled',
      notes: null,
      reasons: [{ serviceId: null, label: 'Checkup' }],
    });
  });

  it('keeps the status and notes that were sent, and trims the reason labels', () => {
    const appointment = toAppointment({
      patientId: 'p1',
      start,
      end,
      status: 'confirmed',
      notes: 'Bring X-rays',
      reasons: [{ serviceId: 's1', label: '  Filling ' }],
    });
    expect(appointment).toMatchObject({
      status: 'confirmed',
      notes: 'Bring X-rays',
      reasons: [{ serviceId: 's1', label: 'Filling' }],
    });
  });
});

describe('toAppointmentChanges', () => {
  it('contains only what was sent', () => {
    expect(toAppointmentChanges({})).toEqual({});
    expect(toAppointmentChanges({ status: 'cancelled' })).toEqual({ status: 'cancelled' });
  });

  it('converts the times and the reasons that were sent', () => {
    expect(toAppointmentChanges({ start, reasons: [{ serviceId: '', label: ' x ' }], notes: null })).toEqual({
      start: new Date(start),
      reasons: [{ serviceId: null, label: 'x' }],
      notes: null,
    });
  });
});

describe('assertEndsAfterStart', () => {
  it('accepts an end after the start', () => {
    expect(() => assertEndsAfterStart({ start: new Date(start), end: new Date(end) })).not.toThrow();
  });

  it.each([[end, start], [start, start]])('refuses the times %s to %s', (from, to) => {
    expect(() => assertEndsAfterStart({ start: new Date(from), end: new Date(to) })).toThrow(InvalidFieldsError);
  });
});
