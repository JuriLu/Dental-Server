import { describe, expect, it } from 'vitest';

import { InvalidFieldsError } from './invalid-fields-error';
import { takeRelated } from './related';

describe('takeRelated', () => {
  it('takes the parameter out and keeps the rest of the query', () => {
    const { related, rest } = takeRelated({ _expand: 'patient', status: 'active' }, '_expand', ['patient']);
    expect([...related]).toEqual(['patient']);
    expect(rest).toEqual({ status: 'active' });
  });

  it('returns nothing related when the parameter is absent', () => {
    const { related, rest } = takeRelated({ status: 'active' }, '_embed', ['appointments']);
    expect(related.size).toBe(0);
    expect(rest).toEqual({ status: 'active' });
  });

  it('accepts the parameter more than once', () => {
    const { related } = takeRelated({ _embed: ['appointments', 'invoices'] }, '_embed', ['appointments', 'invoices']);
    expect([...related]).toEqual(['appointments', 'invoices']);
  });

  it('refuses a value that is not allowed, listing the allowed ones', () => {
    expect.assertions(2);
    try {
      takeRelated({ _embed: 'secrets' }, '_embed', ['appointments', 'invoices']);
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidFieldsError);
      expect((error as InvalidFieldsError).fields).toEqual({ _embed: 'One of: appointments, invoices.' });
    }
  });
});
