import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_CLINIC } from '../clinic/clinic';
import type { RecordRepository } from '../database/record-repository';
import type { Service } from '../price-list/service';
import { InMemoryClinicRepository } from '../test-support/fakes';
import { importMockData, type MockData } from './import-mock-data';

const data: MockData = {
  clinic: { ...DEFAULT_CLINIC, name: 'Imported clinic', updatedAt: '2026-01-01T00:00:00Z' },
  services: [
    { id: '1', name: 'Cleaning', prices: { ALL: 5000, EUR: 50 }, category: null, active: true, translations: { en: null, it: null, sq: null } },
    { id: '2', name: 'Filling', prices: { ALL: 9000, EUR: 90 }, category: null, active: true, translations: { en: null, it: null, sq: null } },
  ],
};

describe('importMockData', () => {
  let clinics: InMemoryClinicRepository;
  let created: Service[];
  let history: boolean;
  let services: Pick<RecordRepository<Service>, 'hasHistory' | 'create'>;

  beforeEach(() => {
    clinics = new InMemoryClinicRepository();
    created = [];
    history = false;
    services = {
      hasHistory: async () => history,
      create: async (service) => {
        created.push(service);
        return { ...service, id: String(created.length), createdAt: new Date(), updatedAt: new Date() };
      },
    };
  });

  it('copies the clinic profile without the mock\'s timestamp, and every service', async () => {
    expect(await importMockData(data, clinics, services)).toEqual({ clinic: true, services: 2 });
    expect(clinics.stored?.name).toBe('Imported clinic');
    expect(created.map((s) => s.name)).toEqual(['Cleaning', 'Filling']);
    expect(created[0]).not.toHaveProperty('id');
  });

  it('leaves a clinic profile that already exists alone', async () => {
    await clinics.save({ ...DEFAULT_CLINIC, name: 'Mine' });
    expect((await importMockData(data, clinics, services)).clinic).toBe(false);
    expect(clinics.stored?.name).toBe('Mine');
  });

  it('imports no services when there are or ever were some', async () => {
    history = true;
    expect((await importMockData(data, clinics, services)).services).toBe(0);
    expect(created).toEqual([]);
  });

  it('copes with a file that has neither', async () => {
    expect(await importMockData({}, clinics, services)).toEqual({ clinic: false, services: 0 });
  });
});
