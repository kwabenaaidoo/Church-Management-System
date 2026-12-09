import { env } from './env.js';

/** Calendar date (YYYY-MM-DD) in the church's timezone. */
export const localDate = (at = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: env.APP_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

export const localTime = (at: Date) =>
  new Intl.DateTimeFormat('en-US', { timeZone: env.APP_TIMEZONE, hour: 'numeric', minute: '2-digit' }).format(at);

/** DATE columns are represented as UTC midnight. */
export const toDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
export const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export const addDays = (day: string, n: number) => {
  const d = toDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d)!;
};

/** The last `n` months as YYYY-MM, oldest first, ending with the month of `day`. */
export function lastMonths(day: string, n: number): string[] {
  const [y, m] = day.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7));
}
