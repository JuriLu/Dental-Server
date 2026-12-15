import { describe, expect, it } from 'vitest';

import { InvalidFieldsError } from './invalid-fields-error';

describe('InvalidFieldsError', () => {
  it('is an error that carries the fields', () => {
    const error = new InvalidFieldsError({ end: 'Must be after start.' });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('InvalidFieldsError');
    expect(error.message).toBe('Some fields are invalid.');
    expect(error.fields).toEqual({ end: 'Must be after start.' });
  });
});
