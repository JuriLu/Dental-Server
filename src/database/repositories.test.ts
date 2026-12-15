import { describe, expect, it } from 'vitest';

import { useTestDatabase } from '../test-support/mongo-test-database';
import { createRepositories, PATIENT_TRASH_DAYS } from './repositories';

const patient = {
  firstName: 'Arta',
  lastName: 'Hoxha',
  phone: '1',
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
  status: 'active' as const,
};

describe('createRepositories', () => {
  const test = useTestDatabase();

  it('provides every repository', async () => {
    const repositories = await createRepositories(test.get().db);
    expect(Object.keys(repositories).sort()).toEqual(
      ['appointments', 'clinic', 'counters', 'invoices', 'patients', 'services', 'sessions', 'users'].sort(),
    );
  });

  it('can run twice on the same database', async () => {
    await createRepositories(test.get().db);
    await expect(createRepositories(test.get().db)).resolves.toBeDefined();
  });

  it('refuses two patients with the same code', async () => {
    const { patients } = await createRepositories(test.get().db);
    await patients.create({ ...patient, code: 'P-0001' });
    await expect(patients.create({ ...patient, code: 'P-0001' })).rejects.toThrow(/duplicate key/);
  });

  it('makes only deleted patients expire from the trash', async () => {
    await createRepositories(test.get().db);
    const indexes = await test.get().db.collection('trash').indexes();
    expect(indexes).toContainEqual(
      expect.objectContaining({
        key: { deletedAt: 1 },
        expireAfterSeconds: PATIENT_TRASH_DAYS * 24 * 60 * 60,
        partialFilterExpression: { collection: 'patients' },
      }),
    );
  });
});
