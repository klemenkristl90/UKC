// The one answer to "what day is it" for the whole app.
import type { ISODate } from './types';

/**
 * Demo clock. null = the real date (since 21. 12. 2026: December and January 2027 are published, February 2027 collects wishes).
 * Set a fixed 'YYYY-MM-DD' to pretend another day in a demo.
 */
export const DEMO_TODAY: ISODate | null = null;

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
