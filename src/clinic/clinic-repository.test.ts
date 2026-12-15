import { describe, expect, it } from 'vitest';

import { useTestDatabase } from '../test-support/mongo-test-database';
import { DEFAULT_CLINIC } from './clinic';
import { MongoClinicRepository } from './clinic-repository';

describe('MongoClinicRepository', () => {
  const test = useTestDatabase();

  it('has no profile until one is saved', async () => {
    expect(await new MongoClinicRepository(test.get().db).find()).toBeNull();
  });

  it('saves the profile with a timestamp and reads it back without the storage id', async () => {
    const clinics = new MongoClinicRepository(test.get().db);
    const saved = await clinics.save({ ...DEFAULT_CLINIC, name: 'Mine' });
    expect(saved).toEqual({ ...DEFAULT_CLINIC, name: 'Mine', updatedAt: expect.any(Date) });
    const found = await clinics.find();
    expect(found).toEqual(saved);
    expect(found).not.toHaveProperty('_id');
  });

  it('keeps a single profile however often it is saved', async () => {
    const clinics = new MongoClinicRepository(test.get().db);
    await clinics.save({ ...DEFAULT_CLINIC, name: 'First' });
    await clinics.save({ ...DEFAULT_CLINIC, name: 'Second' });
    expect(await test.get().db.collection('clinic').countDocuments()).toBe(1);
    expect((await clinics.find())?.name).toBe('Second');
  });
});
