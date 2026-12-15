import { describe, expect, it } from 'vitest';

import { toPatient } from './patient';

const required = { firstName: 'Arta', lastName: 'Hoxha', phone: '+355 69 000 0000' };

describe('toPatient', () => {
  it('fills in everything the client left out', () => {
    expect(toPatient(required)).toEqual({
      ...required,
      gender: null,
      birthDate: null,
      email: null,
      address: null,
      city: null,
      idNumber: null,
      profession: null,
      source: null,
      photoUrl: null,
      allergies: { has: false, details: null },
      medicalNotes: null,
      notes: null,
      emergencyContact: null,
      status: 'active',
    });
  });

  it('keeps what the client sent', () => {
    expect(toPatient({ ...required, city: 'Sarandë', status: 'inactive', allergies: { has: true, details: 'Latex' } })).toMatchObject({
      city: 'Sarandë',
      status: 'inactive',
      allergies: { has: true, details: 'Latex' },
    });
  });
});
