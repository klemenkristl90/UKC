// What "the published schedule" means for this module. Pure functions (tested in other.test.ts next to this file).
import type { Assignment, ISODate, ScheduleVersion } from '@/domain/types';

// The module's clock is the app clock (src/domain/clock.ts).
export { DEMO_TODAY, nowIso, today } from '@/domain/clock';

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
