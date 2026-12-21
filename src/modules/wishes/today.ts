// One place that answers "what day is it" for the wishes module.

// The module's clock is the app clock (src/domain/clock.ts).
export { DEMO_TODAY, nowIso, today } from '@/domain/clock';

const pad = (n: number) => String(n).padStart(2, '0');

/** "8. 1. 2027 ob 14.05" (local time). */
export function formatDateTime(isoTs: string): string {
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return isoTs;
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ob ${d.getHours()}.${pad(d.getMinutes())}`;
}
