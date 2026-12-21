// What "the published schedule" means for this module. Pure functions (tested in other.test.ts next to this file).
import type { Assignment, ISODate, ScheduleVersion } from '@/domain/types';

/**
 * Demo clock. The demo data is January 2027, so "today" is fixed to a day inside that month;
 * otherwise every seeded shift would be in the future or in the past depending on when the demo is opened.
 * Production: replace the body with the real date in Europe/Ljubljana.
 */
export const DEMO_TODAY: ISODate = '2027-01-08';
export function today(): ISODate {
  return DEMO_TODAY;
}
/** Timestamp for new rows: demo date with the real time of day, so new entries sort after the seeded ones. */
export function nowIso(): string {
  return `${today()}T${new Date().toISOString().slice(11)}`;
}

/** The published version of each (month, unit): status 'published' with the highest number. */
export function latestPublished(versions: ScheduleVersion[]): ScheduleVersion[] {
  const best = new Map<string, ScheduleVersion>();
  for (const v of versions) {
    if (v.status !== 'published') continue;
    const k = `${v.month}|${v.unit}`;
    const cur = best.get(k);
    if (!cur || v.number > cur.number) best.set(k, v);
  }
  return [...best.values()].sort((a, b) => a.month.localeCompare(b.month) || a.unit.localeCompare(b.unit));
}

/** Assignments of the published schedule across all units. */
export function publishedAssignments(versions: ScheduleVersion[], assignments: Assignment[]): Assignment[] {
  const ids = new Set(latestPublished(versions).map((v) => v.id));
  return assignments.filter((a) => ids.has(a.versionId));
}

/** Months that have a published schedule, optionally only of one year. */
export function publishedMonths(versions: ScheduleVersion[], year?: number): string[] {
  const months = [...new Set(latestPublished(versions).map((v) => v.month))].sort();
  return year ? months.filter((m) => m.startsWith(`${year}-`)) : months;
}

/** Published version that receives a new row for a day: EzB of that month when it exists, else the first unit. */
export function versionForDate(versions: ScheduleVersion[], date: ISODate): string | null {
  const list = latestPublished(versions).filter((v) => v.month === date.slice(0, 7));
  return (list.find((v) => v.unit === 'EZB') ?? list[0])?.id ?? null;
}
