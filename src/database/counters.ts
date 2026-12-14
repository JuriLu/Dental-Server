import type { Collection, Db } from 'mongodb';

/** Numbers that only go up, so a deleted record's number is never handed out again. */
export interface Counters {
  next(name: string): Promise<number>;
}

type CounterDocument = { _id: string; value: number };

export class MongoCounters implements Counters {
  private readonly counters: Collection<CounterDocument>;

  public constructor(db: Db) {
    this.counters = db.collection<CounterDocument>('counters');
  }

  /** Atomic: two requests can never get the same number. */
  public async next(name: string): Promise<number> {
    const counter = await this.counters.findOneAndUpdate(
      { _id: name },
      { $inc: { value: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    if (!counter) throw new Error('The counter was not created');
    return counter.value;
  }
}
