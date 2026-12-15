import { describe, expect, it } from 'vitest';

import { useTestDatabase } from '../test-support/mongo-test-database';
import { MongoCounters } from './counters';

describe('MongoCounters', () => {
  const test = useTestDatabase();

  it('counts up from 1, separately for each name', async () => {
    const counters = new MongoCounters(test.get().db);
    expect([await counters.next('a'), await counters.next('a'), await counters.next('b')]).toEqual([1, 2, 1]);
  });

  it('never hands out the same number twice, also at once', async () => {
    const counters = new MongoCounters(test.get().db);
    const numbers = await Promise.all(Array.from({ length: 20 }, () => counters.next('a')));
    expect([...numbers].sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });
});
