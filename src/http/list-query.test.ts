import { describe, expect, it } from 'vitest';

import { InvalidFieldsError } from './invalid-fields-error';
import { type ListRules, parseListQuery } from './list-query';

const rules: ListRules = {
  fields: { name: 'string', age: 'number', active: 'boolean', born: 'date', createdAt: 'date' },
  search: ['name', 'city'],
};

function fieldsOf(query: Record<string, unknown>): Readonly<Record<string, string>> {
  try {
    parseListQuery(query, rules);
  } catch (error) {
    if (error instanceof InvalidFieldsError) return error.fields;
    throw error;
  }
  throw new Error('The query was accepted');
}

describe('parseListQuery', () => {
  it('lists everything, oldest first, when the query is empty', () => {
    expect(parseListQuery({}, rules)).toEqual({
      filter: {},
      sort: { createdAt: 1, _id: 1 },
      skip: 0,
      limit: 0,
      paginated: false,
    });
  });

  describe('filters', () => {
    it('matches equal values, and any of several', () => {
      expect(parseListQuery({ name: 'Ann' }, rules).filter).toEqual({ $and: [{ name: { $in: ['Ann'] } }] });
      expect(parseListQuery({ name: ['Ann', 'Bo'] }, rules).filter).toEqual({ $and: [{ name: { $in: ['Ann', 'Bo'] } }] });
    });

    it('converts values to the type of the field', () => {
      expect(parseListQuery({ age: '3', active: 'true', born: '2020-01-02' }, rules).filter).toEqual({
        $and: [
          { age: { $in: [3] } },
          { active: { $in: [true] } },
          { born: { $in: [new Date('2020-01-02')] } },
        ],
      });
    });

    it('reads `id` as the stored `_id`', () => {
      expect(parseListQuery({ id: 'x' }, rules).filter).toEqual({ $and: [{ _id: { $in: ['x'] } }] });
    });

    it('supports _gte, _lte and _ne', () => {
      expect(parseListQuery({ age_gte: '3', age_lte: '9', name_ne: 'Ann' }, rules).filter).toEqual({
        $and: [{ age: { $gte: 3 } }, { age: { $lte: 9 } }, { name: { $nin: ['Ann'] } }],
      });
    });

    it('matches _like as escaped, case-insensitive text', () => {
      expect(parseListQuery({ name_like: 'a.b' }, rules).filter).toEqual({ $and: [{ name: /a\.b/i }] });
    });

    it('searches `q` in every searchable field', () => {
      expect(parseListQuery({ q: 'ann' }, rules).filter).toEqual({ $and: [{ $or: [{ name: /ann/i }, { city: /ann/i }] }] });
    });

    it('never reads the search text as a regular expression', () => {
      const { filter } = parseListQuery({ q: '(a+)+$' }, rules);
      expect(JSON.stringify(filter)).toBeDefined();
      expect(filter).toEqual({ $and: [{ $or: [{ name: /\(a\+\)\+\$/i }, { city: /\(a\+\)\+\$/i }] }] });
    });
  });

  describe('sorting', () => {
    it('sorts by several fields with their own direction, and keeps ids in a fixed order', () => {
      expect(parseListQuery({ _sort: 'name,age', _order: 'desc,asc' }, rules).sort).toEqual({ name: -1, age: 1, _id: 1 });
    });

    it('sorts by id, whatever the letter case of the direction', () => {
      expect(parseListQuery({ _sort: 'id', _order: 'DESC' }, rules).sort).toEqual({ _id: -1 });
    });
  });

  describe('paging', () => {
    it('pages with a default size of 10', () => {
      expect(parseListQuery({ _page: '3' }, rules)).toMatchObject({ skip: 20, limit: 10, paginated: true });
    });

    it('uses the given size, up to 1000', () => {
      expect(parseListQuery({ _page: '2', _limit: '5' }, rules)).toMatchObject({ skip: 5, limit: 5, paginated: true });
      expect(parseListQuery({ _limit: '5' }, rules)).toMatchObject({ skip: 0, limit: 5, paginated: true });
      expect(parseListQuery({ _limit: '5000' }, rules).limit).toBe(1000);
    });
  });

  describe('refusals', () => {
    it.each([
      [{ secret: 'x' }, { secret: 'Unknown field.' }],
      [{ secret_gte: '1' }, { secret_gte: 'Unknown field.' }],
      [{ age: 'abc' }, { age: 'A number.' }],
      [{ age: '' }, { age: 'A number.' }],
      [{ active: 'yes' }, { active: 'true or false.' }],
      [{ born: 'nope' }, { born: 'A date.' }],
      [{ age_like: '1' }, { age_like: 'Only text can be matched.' }],
      [{ _page: '0' }, { _page: 'A whole number from 1.' }],
      [{ _limit: '1.5' }, { _limit: 'A whole number from 1.' }],
      [{ _page: ['1', '2'] }, { _page: 'Send it once.' }],
      [{ _sort: 'secret' }, { _sort: 'Cannot sort by "secret".' }],
      [{ _order: 'up' }, { _order: 'asc or desc.' }],
      [{ q: 'x'.repeat(101) }, { q: 'At most 100 characters.' }],
      [{ name_like: 'x'.repeat(101) }, { name_like: 'At most 100 characters.' }],
    ])('refuses %j', (query, fields) => {
      expect(fieldsOf(query)).toEqual(fields);
    });
  });
});
