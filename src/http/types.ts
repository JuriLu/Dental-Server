/** The `:id` in a route path. */
export type IdParams = { id: string };

/** A query string before `parseListQuery` has checked it. */
export type QueryParams = Readonly<Record<string, unknown>>;
