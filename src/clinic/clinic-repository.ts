import type { Collection, Db } from 'mongodb';

import type { Clinic } from './clinic';

export type StoredClinic = Clinic & { updatedAt: Date };

export interface ClinicRepository {
  /** `null` until the profile is saved for the first time. */
  find(): Promise<StoredClinic | null>;
  save(clinic: Clinic): Promise<StoredClinic>;
}

/** There is one clinic, so one document with a fixed id. */
const ID = 'clinic';

type ClinicDocument = StoredClinic & { _id: string };

export class MongoClinicRepository implements ClinicRepository {
  private readonly clinics: Collection<ClinicDocument>;

  public constructor(db: Db) {
    this.clinics = db.collection<ClinicDocument>('clinic');
  }

  public async find(): Promise<StoredClinic | null> {
    const found = await this.clinics.findOne({ _id: ID });
    if (!found) return null;
    const { _id, ...clinic } = found;
    return clinic;
  }

  public async save(clinic: Clinic): Promise<StoredClinic> {
    const stored = { ...clinic, updatedAt: new Date() };
    await this.clinics.replaceOne({ _id: ID }, stored, { upsert: true });
    return stored;
  }
}
