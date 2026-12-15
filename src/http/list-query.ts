import type { Document, Filter, Sort } from 'mongodb';

import { InvalidFieldsError } from './invalid-fields-error';

export type FieldType = 'string' | 'boolean' | 'number' | 'date';

/** What a collection allows. Anything not listed is refused, so a request cannot reach other fields. */
export type ListRules = {
  /** Fields that can be filtered and sorted on; `id` is always a string. */
  fields: Readonly<Record<string, FieldType>>;
  /** Fields that `q` searches. */
  search: readonly string[];
};

export type ListQuery = {
  filter: Filter<Document>;
  sort: Sort;
  skip: number;
  /** 0 means no limit. */
  limit: number;
  /** True when the response should carry `X-Total-Count`. */
  paginated: boolean;
};

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 1000;
const MAX_TEXT_LENGTH = 100;
const OPERATOR = /^(.+)_(gte|lte|ne|like)$/;

function invalid(name: string, message: string): never {
  throw new InvalidFieldsError({ [name]: message });
}

/** A case-insensitive "contains". Escaped, so the text is never read as a regular expression. */
function contains(name: string, text: string): RegExp {
  if (text.length > MAX_TEXT_LENGTH) invalid(name, `At most ${MAX_TEXT_LENGTH} characters.`);
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

function convert(name: string, value: string, type: FieldType): string | boolean | number | Date {
  if (type === 'string') return value;
  if (type === 'boolean') {
    if (value !== 'true' && value !== 'false') invalid(name, 'true or false.');
    return value === 'true';
  }
  const converted = type === 'number' ? Number(value) : new Date(value);
  if (value === '' || Number.isNaN(Number(converted))) invalid(name, type === 'number' ? 'A number.' : 'A date.');
  return converted;
}

function wholeNumber(name: string, value: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) invalid(name, 'A whole number from 1.');
  return number;
}

function parseSort(rules: ListRules, sort: string | undefined, order: string | undefined): Sort {
  const directions = order?.split(',') ?? [];
  const keys: Record<string, 1 | -1> = {};
  for (const [index, field] of (sort?.split(',') ?? ['createdAt']).entries()) {
    if (field !== 'id' && !Object.hasOwn(rules.fields, field)) invalid('_sort', `Cannot sort by "${field}".`);
    const direction = directions[index]?.toLowerCase() ?? 'asc';
    if (direction !== 'asc' && direction !== 'desc') invalid('_order', 'asc or desc.');
    keys[field === 'id' ? '_id' : field] = direction === 'asc' ? 1 : -1;
  }
  keys._id ??= 1; // a fixed order for equal values, so pages do not overlap
  return keys;
}

/** Translates the list parameters (`_page`, `_sort`, `_like`, ...) into a MongoDB query. */
export function parseListQuery(query: Readonly<Record<string, unknown>>, rules: ListRules): ListQuery {
  const conditions: Filter<Document>[] = [];
  const single: Record<string, string> = {};

  for (const [name, raw] of Object.entries(query)) {
    const values = (Array.isArray(raw) ? raw : [raw]).map(String);
    if (['q', '_sort', '_order', '_page', '_limit'].includes(name)) {
      if (values.length > 1) invalid(name, 'Send it once.');
      single[name] = values[0] ?? '';
      continue;
    }

    const operator = Object.hasOwn(rules.fields, name) ? null : OPERATOR.exec(name);
    const field = operator?.[1] ?? name;
    const type = field === 'id' ? 'string' : Object.hasOwn(rules.fields, field) ? rules.fields[field] : undefined;
    if (!type) invalid(name, 'Unknown field.');
    const key = field === 'id' ? '_id' : field;
    const kind = operator?.[2];

    if (kind === 'like') {
      if (type !== 'string') invalid(name, 'Only text can be matched.');
      for (const value of values) conditions.push({ [key]: contains(name, value) });
      continue;
    }
    const converted = values.map((value) => convert(name, value, type));
    if (!kind) conditions.push({ [key]: { $in: converted } });
    else if (kind === 'ne') conditions.push({ [key]: { $nin: converted } });
    else for (const value of converted) conditions.push({ [key]: { [`$${kind}`]: value } });
  }

  if (single.q) {
    const pattern = contains('q', single.q);
    conditions.push({ $or: rules.search.map((field) => ({ [field]: pattern })) });
  }

  const page = single._page === undefined ? undefined : wholeNumber('_page', single._page);
  const requested = single._limit === undefined ? undefined : wholeNumber('_limit', single._limit);
  const limit = Math.min(requested ?? (page ? DEFAULT_PAGE_SIZE : 0), MAX_PAGE_SIZE);

  return {
    filter: conditions.length > 0 ? { $and: conditions } : {},
    sort: parseSort(rules, single._sort, single._order),
    skip: page ? (page - 1) * limit : 0,
    limit,
    paginated: page !== undefined || requested !== undefined,
  };
}
