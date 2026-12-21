import type { ISODate } from '@/domain/types';

/** "Today" for the whole module. Demo: a fixed day inside the seeded month. Replace with the real date in production. */
export function today(): ISODate {
  return '2027-01-08';
}

/**
 * Timestamp for stored rows (versions, notifications, audit): the demo date with the real time of day,
 * like the other modules, so new rows sort after the seeded ones. Production: new Date().toISOString().
 */
export function nowIso(): string {
  return `${today()}T${new Date().toISOString().slice(11)}`;
}
