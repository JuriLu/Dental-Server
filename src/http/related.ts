import { InvalidFieldsError } from './invalid-fields-error';

/** Takes `_expand` or `_embed` out of a query and checks that what it asks for exists. */
export function takeRelated<T extends string>(
  query: Readonly<Record<string, unknown>>,
  name: '_expand' | '_embed',
  allowed: readonly T[],
): { related: Set<T>; rest: Record<string, unknown> } {
  const { [name]: raw, ...rest } = query;
  const values = raw === undefined ? [] : (Array.isArray(raw) ? raw : [raw]).map(String);
  for (const value of values) {
    if (!(allowed as readonly string[]).includes(value)) {
      throw new InvalidFieldsError({ [name]: `One of: ${allowed.join(', ')}.` });
    }
  }
  return { related: new Set(values as T[]), rest };
}
