import { randomUUID } from 'node:crypto';

import type { Collection, Db, Document, Filter, WithId } from 'mongodb';

import type { ListQuery } from '../http/list-query';

/** A record as the API sends it: string id and server-owned timestamps. */
export type StoredRecord<T> = T & { id: string; createdAt: Date; updatedAt: Date };

export interface RecordRepository<T extends object> {
  list(query: ListQuery): Promise<{ items: StoredRecord<T>[]; total: number }>;
  findById(id: string): Promise<StoredRecord<T> | null>;
  findByIds(ids: readonly string[]): Promise<StoredRecord<T>[]>;
  findWhere(filter: Filter<Document>): Promise<StoredRecord<T>[]>;
  count(filter: Filter<Document>): Promise<number>;
  create(input: T): Promise<StoredRecord<T>>;
  /** Sets the given top-level fields; `null` when there is no such record. */
  update(id: string, changes: Partial<T>): Promise<StoredRecord<T> | null>;
  /** Moves the record to `trash`; false when there is no such record. */
  remove(id: string): Promise<boolean>;
  /** True if a record was ever saved here, including deleted ones. */
  hasHistory(): Promise<boolean>;
}

type RecordDocument = Document & { _id: string };
type TrashDocument = { _id: string; collection: string; deletedAt: Date; record: Document };

export class MongoRecordRepository<T extends object> implements RecordRepository<T> {
  private readonly records: Collection<RecordDocument>;
  private readonly trash: Collection<TrashDocument>;

  /** `upgrade` brings a record saved by an older version to the current shape each time it is read. */
  public constructor(
    db: Db,
    private readonly name: string,
    private readonly upgrade: (record: StoredRecord<T>) => StoredRecord<T> = (record) => record,
  ) {
    this.records = db.collection<RecordDocument>(name);
    this.trash = db.collection<TrashDocument>('trash');
  }

  public async list({ filter, sort, skip, limit, paginated }: ListQuery): Promise<{ items: StoredRecord<T>[]; total: number }> {
    const found = await this.records
      .find(filter as Document, { collation: { locale: 'en' } }) // sorts "é" next to "e", not after "z"
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .toArray();
    const total = paginated ? await this.records.countDocuments(filter as Document, { collation: { locale: 'en' } }) : found.length;
    return { items: found.map((document) => this.toRecord(document)), total };
  }

  public async findById(id: string): Promise<StoredRecord<T> | null> {
    const found = await this.records.findOne({ _id: id });
    return found && this.toRecord(found);
  }

  public async findByIds(ids: readonly string[]): Promise<StoredRecord<T>[]> {
    const found = await this.records.find({ _id: { $in: [...ids] } }).toArray();
    return found.map((document) => this.toRecord(document));
  }

  public async findWhere(filter: Filter<Document>): Promise<StoredRecord<T>[]> {
    const found = await this.records.find(filter as Document).toArray();
    return found.map((document) => this.toRecord(document));
  }

  public async count(filter: Filter<Document>): Promise<number> {
    return this.records.countDocuments(filter as Document);
  }

  public async create(input: T): Promise<StoredRecord<T>> {
    const now = new Date();
    const document: RecordDocument = { ...input, _id: randomUUID(), createdAt: now, updatedAt: now };
    await this.records.insertOne(document);
    return this.toRecord(document);
  }

  public async update(id: string, changes: Partial<T>): Promise<StoredRecord<T> | null> {
    const updated = await this.records.findOneAndUpdate(
      { _id: id },
      { $set: { ...changes, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    return updated && this.toRecord(updated);
  }

  public async remove(id: string): Promise<boolean> {
    const record = await this.records.findOne({ _id: id });
    if (!record) return false;
    // Copied before it is deleted: if this stops half-way the record still exists, and deleting again works.
    await this.trash.replaceOne(
      { _id: `${this.name}:${id}` },
      { collection: this.name, deletedAt: new Date(), record },
      { upsert: true },
    );
    await this.records.deleteOne({ _id: id });
    return true;
  }

  public async hasHistory(): Promise<boolean> {
    if (await this.records.findOne({})) return true;
    return (await this.trash.findOne({ collection: this.name })) !== null;
  }

  private toRecord({ _id, ...fields }: WithId<RecordDocument> | RecordDocument): StoredRecord<T> {
    // The one cast: MongoDB cannot type a collection by a generic `T`, but every writer here stores a `T`.
    return this.upgrade({ id: _id, ...(fields as unknown as T & { createdAt: Date; updatedAt: Date }) });
  }
}
