// One place that answers "what day is it" for the wishes module.
import type { ISODate } from '@/domain/types';

/**
 * Demo clock. The seed collects wishes for February 2027 with a deadline on 15 January 2027, so the
 * demo pretends it is 8 January 2027; otherwise the real date could fall after the deadline and the
 * month would open read-only. Set to null to use the real date (production).
 */
export const DEMO_TODAY: ISODate | null = '2027-01-08';

const pad = (n: number) => String(n).padStart(2, '0');

export function today(): ISODate {
  if (DEMO_TODAY) return DEMO_TODAY;
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Timestamp for stored rows: the demo date with the real wall-clock time. */
export function nowIso(): string {
  const d = new Date();
  if (!DEMO_TODAY) return d.toISOString();
  return `${DEMO_TODAY}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
}

/** "8. 1. 2027 ob 14.05" (local time). */
export function formatDateTime(isoTs: string): string {
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return isoTs;
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ob ${d.getHours()}.${pad(d.getMinutes())}`;
}
