// The one answer to "what day is it" for the whole app.
import type { ISODate } from './types';

/**
 * Demo clock. The seed is January 2027 (published) and February 2027 (collecting wishes, deadline 15 January),
 * so the demo pretends it is 8 January 2027; otherwise every seeded shift would be in the past or the future
 * depending on when the demo is opened. Set to null for the real date (production).
 */
export const DEMO_TODAY: ISODate | null = '2027-01-08';

const pad = (n: number) => String(n).padStart(2, '0');

/** Today as 'YYYY-MM-DD' (local date). */
export function today(): ISODate {
  if (DEMO_TODAY) return DEMO_TODAY;
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Timestamp for stored rows: in the demo the demo date with the real time of day, so new rows sort after the seeded ones. */
export function nowIso(): string {
  const iso = new Date().toISOString();
  return DEMO_TODAY ? `${DEMO_TODAY}T${iso.slice(11)}` : iso;
}
