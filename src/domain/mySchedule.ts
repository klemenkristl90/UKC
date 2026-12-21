// Employee view: my shifts from the latest published versions of all units, with times and co-workers.
import type { Assignment, Holiday, ISODate, ScheduleVersion, ShiftType, WorkPost } from './types';
import { isWeekend } from './dates';
import { isHoliday } from './holidays';
import { latestPublished } from './schedule';
import { shiftTypeMap } from './shiftTypes';

export interface ShiftTimes { start: string; end: string; /** Weekend / holiday times were used. */ special: boolean }

/** Times of a shift on a date: weekend and holiday times when the shift type has them. */
export function shiftTimes(t: Pick<ShiftType, 'start' | 'end' | 'weekendStart' | 'weekendEnd'> | undefined, date: ISODate, holidays: Holiday[]): ShiftTimes | null {
  if (!t) return null;
  const special = isWeekend(date) || isHoliday(date, holidays);
  if (special && t.weekendStart && t.weekendEnd) {
    return { start: t.weekendStart, end: t.weekendEnd, special: t.weekendStart !== t.start || t.weekendEnd !== t.end };
  }
  if (t.start && t.end) return { start: t.start, end: t.end, special: false };
  return null;
}

/** Latest published version of every (month, unit) pair. */
export function publishedVersions(versions: ScheduleVersion[]): ScheduleVersion[] {
  const keys = new Set(versions.filter((v) => v.status === 'published').map((v) => `${v.month}|${v.unit}`));
  return [...keys].map((k) => { const [m, u] = k.split('|'); return latestPublished(versions, m, u as ScheduleVersion['unit'])!; });
}

export interface MyShift {
  date: ISODate;
  code: string;
  /** Text to show: post label for 'posts' schedules, otherwise the code. */
  label: string;
  name: string;
  unit: string;
  kind: ShiftType['kind'];
  isNight: boolean;
  times: ShiftTimes | null;
  /** Other people on the same shift group (same post section for pripravniki) that day. */
  coworkers: string[];
}

/**
 * Everything one person has in the given (published) versions. The same code on the same day in two
 * units is one shift. Codes of kind 'other' (rotation marks) are left out.
 */
export function myShifts(
  personId: string, versions: ScheduleVersion[], assignments: Assignment[],
  types: ShiftType[], posts: WorkPost[], holidays: Holiday[],
): MyShift[] {
  const tmap = shiftTypeMap(types);
  const pmap = new Map(posts.map((p) => [p.id, p]));
  const vmap = new Map(versions.map((v) => [v.id, v]));
  const groupKey = (a: Assignment): string | null => {
    const t = tmap.get(a.code);
    if (!t || t.kind !== 'shift') return null;
    const post = a.post ? pmap.get(a.post) : undefined;
    return `${a.date}|${post ? `${post.section}|${a.code}` : t.group}`;
  };
  const byGroup = new Map<string, Set<string>>();
  const mine: Assignment[] = [];
  for (const a of assignments) {
    if (!vmap.has(a.versionId)) continue;
    const g = groupKey(a);
    if (g) { const s = byGroup.get(g); if (s) s.add(a.personId); else byGroup.set(g, new Set([a.personId])); }
    if (a.personId === personId) mine.push(a);
  }
  const seen = new Set<string>();
  const out: MyShift[] = [];
  for (const a of mine) {
    const t = tmap.get(a.code);
    if (!t || t.kind === 'other') continue;
    const k = `${a.date}|${a.code}|${a.post ?? ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const post = a.post ? pmap.get(a.post) : undefined;
    const g = groupKey(a);
    out.push({
      date: a.date, code: a.code, label: post ? post.label : a.code, name: post ? `${post.section}, ${post.label}` : t.name,
      unit: vmap.get(a.versionId)!.unit, kind: t.kind, isNight: t.isNight,
      times: post?.start && post.end ? { start: post.start, end: post.end, special: false } : shiftTimes(t, a.date, holidays),
      coworkers: g ? [...(byGroup.get(g) ?? [])].filter((id) => id !== personId).sort() : [],
    });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || (x.times?.start ?? '').localeCompare(y.times?.start ?? ''));
}

/** First real shift (not an absence) on or after today. */
export function nextShift(shifts: MyShift[], today: ISODate): MyShift | undefined {
  return shifts.find((s) => s.kind === 'shift' && s.date >= today);
}
