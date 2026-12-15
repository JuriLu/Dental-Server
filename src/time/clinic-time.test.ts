import { describe, expect, it } from 'vitest';

import { clinicDate, clinicDayRange } from './clinic-time';

const iso = ({ from, to }: { from: Date; to: Date }): [string, string] => [from.toISOString(), to.toISOString()];

describe('clinicDate', () => {
  it('reads the date on the clinic wall in winter (UTC+1)', () => {
    expect(clinicDate(new Date('2026-01-15T22:59:59Z'))).toBe('2026-01-15');
    expect(clinicDate(new Date('2026-01-15T23:00:00Z'))).toBe('2026-01-16');
  });

  it('reads the date on the clinic wall in summer (UTC+2)', () => {
    expect(clinicDate(new Date('2026-07-15T21:59:59Z'))).toBe('2026-07-15');
    expect(clinicDate(new Date('2026-07-15T22:00:00Z'))).toBe('2026-07-16');
  });

  it('rolls over the year', () => {
    expect(clinicDate(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });
});

describe('clinicDayRange', () => {
  it('spans a winter day', () => {
    expect(iso(clinicDayRange('2026-01-15'))).toEqual(['2026-01-14T23:00:00.000Z', '2026-01-15T23:00:00.000Z']);
  });

  it('spans a summer day', () => {
    expect(iso(clinicDayRange('2026-07-15'))).toEqual(['2026-07-14T22:00:00.000Z', '2026-07-15T22:00:00.000Z']);
  });

  it('lasts 23 hours when the clocks go forward', () => {
    const range = clinicDayRange('2026-03-29');
    expect(iso(range)).toEqual(['2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z']);
    expect((range.to.getTime() - range.from.getTime()) / 3_600_000).toBe(23);
  });

  it('lasts 25 hours when the clocks go back', () => {
    const range = clinicDayRange('2026-10-25');
    expect(iso(range)).toEqual(['2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z']);
    expect((range.to.getTime() - range.from.getTime()) / 3_600_000).toBe(25);
  });

  it('ends on the next month and year correctly', () => {
    expect(iso(clinicDayRange('2026-01-31'))[1]).toBe('2026-01-31T23:00:00.000Z');
    expect(iso(clinicDayRange('2026-12-31'))[1]).toBe('2026-12-31T23:00:00.000Z');
  });

  it('agrees with clinicDate about where a day starts', () => {
    const { from, to } = clinicDayRange('2026-03-29');
    expect(clinicDate(from)).toBe('2026-03-29');
    expect(clinicDate(new Date(to.getTime() - 1))).toBe('2026-03-29');
    expect(clinicDate(to)).toBe('2026-03-30');
  });
});
