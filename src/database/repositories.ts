import type { Db } from 'mongodb';

import { MongoSessionRepository, type SessionRepository } from '../auth/session-repository';
import { type ClinicRepository, MongoClinicRepository } from '../clinic/clinic-repository';
import type { Service } from '../price-list/service';
import { MongoUserRepository, type UserRepository } from '../users/user-repository';
import { MongoRecordRepository, type RecordRepository } from './record-repository';

/** Everything the API stores. */
export type Repositories = {
  users: UserRepository;
  sessions: SessionRepository;
  clinic: ClinicRepository;
  services: RecordRepository<Service>;
};

export async function createRepositories(db: Db): Promise<Repositories> {
  return {
    users: await MongoUserRepository.create(db),
    sessions: await MongoSessionRepository.create(db),
    clinic: new MongoClinicRepository(db),
    services: new MongoRecordRepository<Service>(db, 'services'),
  };
}
