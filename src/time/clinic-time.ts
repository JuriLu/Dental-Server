/** The clinic's time zone. The server runs in UTC, so "today" must not come from the computer's clock. */
export const CLINIC_TIME_ZONE = 'Europe/Tirane';

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: CLINIC_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** What the clinic's wall clock reads at `instant`, written as if it were UTC. */
function wallTime(instant: number): number {
  const read = Object.fromEntries(parts.formatToParts(instant).map((p) => [p.type, Number(p.value)]));
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = read;
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** `YYYY-MM-DD` at the clinic. */
export function clinicDate(instant: Date): string {
  return new Date(wallTime(instant.getTime())).toISOString().slice(0, 10);
}

/** The first instant of a day at the clinic, and of the next one. A day can last 23 or 25 hours. */
export function clinicDayRange(date: string): { from: Date; to: Date } {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const midnight = (dayOfMonth: number): Date => {
    const wall = Date.UTC(year, month - 1, dayOfMonth);
    // The offset is read twice: the first guess can fall on the other side of a clock change.
    const guess = wall - (wallTime(wall) - wall);
    return new Date(wall - (wallTime(guess) - guess));
  };
  return { from: midnight(day), to: midnight(day + 1) };
}
