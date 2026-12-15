import { describe, expect, it } from 'vitest';

import { InvalidFieldsError } from '../http/invalid-fields-error';
import { addDays, completeInvoice, formatInvoiceNumber, priceItems, withUnitDiscounts } from './invoice';

const defaults = { currency: 'ALL', issueDate: '2035-06-15', validUntil: '2035-07-15', status: 'issued' } as const;
const line = { description: 'Filling', qty: 1, unitPrice: 100 };

describe('priceItems', () => {
  it('works out lines, subtotal, discounts and total, rounded to cents', () => {
    const priced = priceItems([
      { ...line, qty: 3, unitPrice: 33.33, discount: 0.99 },
      { ...line, description: ' Crown ', tooth: ' 36 ', qty: 1.5, unitPrice: 10.01 },
    ]);
    expect(priced.items.map((i) => i.lineTotal)).toEqual([97.02, 15.02]);
    expect(priced).toMatchObject({ subtotal: 115.01, discountTotal: 2.97, total: 112.04 });
    expect(priced.items[1]).toMatchObject({ description: 'Crown', tooth: '36', serviceId: null, discount: 0 });
  });

  it('takes the discount off every unit', () => {
    expect(priceItems([{ ...line, qty: 2, unitPrice: 4000, discount: 2000 }])).toMatchObject({
      subtotal: 8000,
      discountTotal: 4000,
      total: 4000,
    });
  });

  it.each([
    [{ ...line, qty: 2, discount: 150 }, 'items[0].discount'],
    [{ ...line, qty: 0 }, 'items[0].qty'],
    [{ ...line, discount: 100.01 }, 'items[0].discount'],
  ])('refuses %j', (bad, field) => {
    expect(() => priceItems([bad])).toThrow(InvalidFieldsError);
    try {
      priceItems([bad]);
    } catch (error) {
      expect(Object.keys((error as InvalidFieldsError).fields)).toEqual([field]);
    }
  });
});

describe('withUnitDiscounts', () => {
  const saved = { serviceId: null, description: 'Filling', tooth: null, unitPrice: 4000 };

  it('shows a discount saved for the whole line per unit, and leaves the line total', () => {
    const old = { items: [{ ...saved, qty: 2, discount: 2000, lineTotal: 6000 }] };
    const upgraded = withUnitDiscounts(old);
    expect(upgraded.items[0]).toMatchObject({ discount: 1000, lineTotal: 6000 });
    expect(withUnitDiscounts(upgraded)).toEqual(upgraded);
  });

  it('leaves per-unit discounts, single units and lines without a discount alone', () => {
    const current = {
      items: [
        { ...saved, qty: 2, discount: 2000, lineTotal: 4000 },
        { ...saved, qty: 1, discount: 500, lineTotal: 3500 },
        { ...saved, qty: 3, discount: 0, lineTotal: 12000 },
      ],
    };
    expect(withUnitDiscounts(current)).toEqual(current);
  });
});

describe('completeInvoice', () => {
  it('fills in what is left out', () => {
    expect(completeInvoice({ patientId: 'p', items: [line] }, defaults)).toMatchObject({
      currency: 'ALL',
      issueDate: '2035-06-15',
      validUntil: '2035-07-15',
      status: 'issued',
      notes: null,
      language: null,
      paymentMethod: 'cash',
      showDueDate: false,
      total: 100,
    });
  });

  it('refuses a validity that ends before the issue date', () => {
    expect(() => completeInvoice({ patientId: 'p', items: [line], issueDate: '2035-08-01' }, defaults)).toThrow(
      InvalidFieldsError,
    );
  });
});

describe('dates and numbers', () => {
  it('adds days across months and leap days', () => {
    expect(addDays('2035-12-15', 30)).toBe('2036-01-14');
    expect(addDays('2036-02-28', 1)).toBe('2036-02-29');
  });

  it('writes the number with the issue year and four digits', () => {
    expect(formatInvoiceNumber('PF', '2035-06-15', 3)).toBe('PF-2035-0003');
    expect(formatInvoiceNumber('PF', '2035-06-15', 12345)).toBe('PF-2035-12345');
  });
});
