/** What the HTTP layer needs to know about the database. */
export interface Database {
  /** Resolves when the database answers; rejects otherwise. */
  ping(): Promise<void>;
  close(): Promise<void>;
}
