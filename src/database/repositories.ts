import type { Db } from 'mongodb';

import type { Appointment } from '../appointments/appointment';
import { MongoSessionRepository, type SessionRepository } from '../auth/session-repository';
import { type ClinicRepository, MongoClinicRepository } from '../clinic/clinic-repository';
import { type Invoice, withUnitDiscounts } from '../invoices/invoice';
import type { Patient } from '../patients/patient';
import type { Service } from '../price-list/service';
import { MongoUserRepository, type UserRepository } from '../users/user-repository';
import { type Counters, MongoCounters } from './counters';
import { MongoRecordRepository, type RecordRepository } from './record-repository';

/** A deleted patient can be recovered from `trash` this long, then MongoDB erases it. */
export const PATIENT_TRASH_DAYS = 90;

/** Everything the API stores. */
export type Repositories = {
  users: UserRepository;
  sessions: SessionRepository;
  clinic: ClinicRepository;
  services: RecordRepository<Service>;
  patients: RecordRepository<Patient>;
  appointments: RecordRepository<Appointment>;
  invoices: RecordRepository<Invoice>;
  counters: Counters;
};

export async function createRepositories(db: Db): Promise<Repositories> {
  await db.collection('patients').createIndex({ code: 1 }, { unique: true });
  await db.collection('appointments').createIndex({ start: 1 });
  await db.collection('appointments').createIndex({ patientId: 1 });
  await db.collection('invoices').createIndex({ number: 1 }, { unique: true });
  await db.collection('invoices').createIndex({ patientId: 1 });
  // Only patients expire; other deleted records stay.
  await db.collection('trash').createIndex(
    { deletedAt: 1 },
    { expireAfterSeconds: PATIENT_TRASH_DAYS * 24 * 60 * 60, partialFilterExpression: { collection: 'patients' } },
  );
  return {
    users: await MongoUserRepository.create(db),
    sessions: await MongoSessionRepository.create(db),
    clinic: new MongoClinicRepository(db),
    services: new MongoRecordRepository<Service>(db, 'services'),
    patients: new MongoRecordRepository<Patient>(db, 'patients'),
    appointments: new MongoRecordRepository<Appointment>(db, 'appointments'),
    invoices: new MongoRecordRepository<Invoice>(db, 'invoices', withUnitDiscounts),
    counters: new MongoCounters(db),
  };
}
