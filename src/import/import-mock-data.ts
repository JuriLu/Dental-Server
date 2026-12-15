import { type Clinic, DEFAULT_CLINIC, replaceClinic } from '../clinic/clinic';
import type { ClinicRepository } from '../clinic/clinic-repository';
import type { RecordRepository } from '../database/record-repository';
import { type Service, toService } from '../price-list/service';

/** The parts of the mock's db.json that are imported; patients and invoices are demo data and stay behind. */
export type MockData = {
  clinic?: Clinic & { updatedAt?: string };
  services?: (Service & { id?: string })[];
};

export type ImportResult = { clinic: boolean; services: number };

/** Copies the clinic profile and price list. Never overwrites: what is already there is left alone. */
export async function importMockData(
  data: MockData,
  clinics: ClinicRepository,
  services: Pick<RecordRepository<Service>, 'hasHistory' | 'create'>,
): Promise<ImportResult> {
  const result: ImportResult = { clinic: false, services: 0 };

  if (data.clinic && !(await clinics.find())) {
    const { updatedAt: _updatedAt, ...clinic } = data.clinic;
    await clinics.save(replaceClinic(DEFAULT_CLINIC, clinic));
    result.clinic = true;
  }

  // Deleted services count too, so a second run does not bring them back.
  if (!(await services.hasHistory())) {
    for (const service of data.services ?? []) {
      await services.create(toService(service));
      result.services += 1;
    }
  }
  return result;
}
