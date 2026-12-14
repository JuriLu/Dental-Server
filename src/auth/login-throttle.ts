export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60 * 1000;

type Window = { attempts: number; endsAt: number };

/**
 * Allows 5 failed logins per client in 15 minutes. Kept in memory: there is one server instance, and a restart
 * clears the counts.
 */
export class LoginThrottle {
  private readonly windows = new Map<string, Window>();

  public constructor(private readonly clock: () => Date) {}

  /**
   * Counts an attempt before the password is checked, so parallel requests cannot slip past the limit.
   * Returns the seconds to wait when the client is blocked, otherwise 0.
   */
  public register(client: string): number {
    const now = this.clock().getTime();
    for (const [key, { endsAt }] of this.windows) if (endsAt <= now) this.windows.delete(key);

    const window = this.windows.get(client) ?? { attempts: 0, endsAt: now + WINDOW_MS };
    if (window.attempts >= MAX_FAILURES) return Math.ceil((window.endsAt - now) / 1000);
    window.attempts += 1;
    this.windows.set(client, window);
    return 0;
  }

  /** A successful login clears the client's failures. */
  public clear(client: string): void {
    this.windows.delete(client);
  }
}
