import type { Collection, Db } from 'mongodb';

/** Numbers that only go up, so a deleted record's number is never handed out again. */
export interface Counters {
  next(name: string): Promise<number>;
  /** The last number handed out; 0 if none yet. */
  current(name: string): Promise<number>;
  /** Makes sure the next number is above `value`. Never lowers a counter. */
  raiseTo(name: string, value: number): Promise<void>;
}

type CounterDocument = { _id: string; value: number };

export class MongoCounters implements Counters {
  private readonly counters: Collection<CounterDocument>;

  public constructor(db: Db) {
    this.counters = db.collection<CounterDocument>('counters');
  }

  public async current(name: string): Promise<number> {
    return (await this.counters.findOne({ _id: name }))?.value ?? 0;
  }

  public async raiseTo(name: string, value: number): Promise<void> {
    await this.counters.updateOne({ _id: name }, { $max: { value } }, { upsert: true });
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
