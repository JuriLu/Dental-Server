import { beforeEach, describe, expect, it } from 'vitest';

import type { ListQuery } from '../http/list-query';
import { useTestDatabase } from '../test-support/mongo-test-database';
import { MongoRecordRepository } from './record-repository';

type Thing = { name: string; size: number };

const all: ListQuery = { filter: {}, sort: { name: 1, _id: 1 }, skip: 0, limit: 0, paginated: false };

describe('MongoRecordRepository', () => {
  const test = useTestDatabase();
  let things: MongoRecordRepository<Thing>;

  beforeEach(() => {
    things = new MongoRecordRepository<Thing>(test.get().db, 'things');
  });

  it('creates a record with a string id and timestamps', async () => {
    const created = await things.create({ name: 'a', size: 1 });
    expect(created).toEqual({ id: expect.any(String), name: 'a', size: 1, createdAt: expect.any(Date), updatedAt: expect.any(Date) });
    expect(created).not.toHaveProperty('_id');
    expect(await things.findById(created.id)).toEqual(created);
  });

  it('finds nothing for an unknown id', async () => {
    expect(await things.findById('missing')).toBeNull();
  });

  it('finds records by id, by filter, and counts them', async () => {
    const a = await things.create({ name: 'a', size: 1 });
    const b = await things.create({ name: 'b', size: 2 });
    await things.create({ name: 'c', size: 2 });
    expect((await things.findByIds([a.id, b.id, 'missing'])).map((t) => t.name).sort()).toEqual(['a', 'b']);
    expect(await things.findByIds([])).toEqual([]);
    expect((await things.findWhere({ size: 2 })).map((t) => t.name).sort()).toEqual(['b', 'c']);
    expect(await things.count({ size: 2 })).toBe(2);
    expect(await things.count({})).toBe(3);
  });

  describe('list', () => {
    beforeEach(async () => {
      for (const name of ['b', 'é', 'e', 'z', 'a']) await things.create({ name, size: 1 });
    });

    it('returns everything, with the total, when not paginated', async () => {
      const { items, total } = await things.list(all);
      expect(items).toHaveLength(5);
      expect(total).toBe(5);
    });

    it('sorts accented letters next to their plain ones', async () => {
      expect((await things.list(all)).items.map((t) => t.name)).toEqual(['a', 'b', 'e', 'é', 'z']);
    });

    it('pages, and reports the total of the whole match', async () => {
      const { items, total } = await things.list({ ...all, skip: 2, limit: 2, paginated: true });
      expect(items.map((t) => t.name)).toEqual(['e', 'é']);
      expect(total).toBe(5);
    });

    it('filters before it counts', async () => {
      const { items, total } = await things.list({ ...all, filter: { name: { $in: ['a', 'b'] } }, limit: 1, paginated: true });
      expect(items).toHaveLength(1);
      expect(total).toBe(2);
    });
  });

  describe('update', () => {
    it('sets only the given fields and moves updatedAt', async () => {
      const created = await things.create({ name: 'a', size: 1 });
      await new Promise((resolve) => setTimeout(resolve, 5));
      const updated = await things.update(created.id, { size: 9 });
      expect(updated).toMatchObject({ id: created.id, name: 'a', size: 9, createdAt: created.createdAt });
      expect(updated?.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
      expect(await things.findById(created.id)).toEqual(updated);
    });

    it('returns null for an unknown record', async () => {
      expect(await things.update('missing', { size: 1 })).toBeNull();
    });
  });

  describe('remove', () => {
    it('moves the record to the trash', async () => {
      const created = await things.create({ name: 'a', size: 1 });
      expect(await things.remove(created.id)).toBe(true);
      expect(await things.findById(created.id)).toBeNull();
      const trashed = await test.get().db.collection('trash').findOne({ _id: `things:${created.id}` as never });
      expect(trashed).toMatchObject({ collection: 'things', deletedAt: expect.any(Date), record: { _id: created.id, name: 'a' } });
    });

    it('returns false for an unknown record', async () => {
      expect(await things.remove('missing')).toBe(false);
    });
  });

  describe('hasHistory', () => {
    it('is false until something was saved, and stays true after it is deleted', async () => {
      expect(await things.hasHistory()).toBe(false);
      const created = await things.create({ name: 'a', size: 1 });
      expect(await things.hasHistory()).toBe(true);
      await things.remove(created.id);
      expect(await things.hasHistory()).toBe(true);
    });

    it('does not count the history of another collection', async () => {
      const other = new MongoRecordRepository<Thing>(test.get().db, 'others');
      const created = await other.create({ name: 'a', size: 1 });
      await other.remove(created.id);
      expect(await things.hasHistory()).toBe(false);
    });
  });
});
