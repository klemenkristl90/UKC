// Conflicts between the schedules of different units (one person, several editors).
import type { Assignment, ShiftType } from './types';
import { addDays } from './dates';
import { shiftTypeMap } from './shiftTypes';

export interface UnitAssignment extends Pick<Assignment, 'personId' | 'date' | 'code' | 'post'> {
  /** Board / version unit the entry comes from. */
  unit: string;
}

export interface CrossConflict {
  kind: 'same_day' | 'day_after_night';
  personId: string;
  /** Day to fix (for day_after_night: the day after the night). */
  date: string;
  units: [string, string];
  codes: [string, string];
  message: string;
}

/** The same entry written in two units' schedules is one obligation: keep the first. */
export function uniqueAssignments<T extends Pick<Assignment, 'personId' | 'date' | 'code'>>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((a) => {
    const k = `${a.personId}|${a.date}|${a.code}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * - same_day: a person has different entries on one day in two units (same code in both = agreement, no conflict).
 * - day_after_night: a day shift in one unit on the day after a night shift from another unit.
 * Codes of kind 'other' (rotation marks, X) and unknown codes are ignored.
 */
export function crossUnitConflicts(list: UnitAssignment[], types: ShiftType[]): CrossConflict[] {
  const map = shiftTypeMap(types);
  const byPersonDay = new Map<string, UnitAssignment[]>();
  for (const a of list) {
    const t = map.get(a.code);
    if (!t || t.kind === 'other') continue;
    const k = `${a.personId}|${a.date}`;
    const cur = byPersonDay.get(k);
    if (cur) cur.push(a); else byPersonDay.set(k, [a]);
  }
  const out: CrossConflict[] = [];
  for (const [k, day] of byPersonDay) {
    const [personId, date] = k.split('|');
    pair: for (let i = 0; i < day.length; i++) {
      for (let j = i + 1; j < day.length; j++) {
        const a = day[i], b = day[j];
        if (a.unit === b.unit || a.code === b.code) continue;
        out.push({
          kind: 'same_day', personId, date, units: [a.unit, b.unit], codes: [a.code, b.code],
          message: `Dva urnika isti dan: ${a.code} (${a.unit}) in ${b.code} (${b.unit})`,
        });
        break pair;
      }
    }
    const nights = day.filter((a) => map.get(a.code)?.isNight);
    if (!nights.length) continue;
    const nextDate = addDays(date, 1);
    const next = byPersonDay.get(`${personId}|${nextDate}`) ?? [];
    for (const d of next) {
      const t = map.get(d.code)!;
      if (t.kind !== 'shift' || t.isNight) continue;
      const night = nights.find((n) => n.unit !== d.unit);
      // If the day's own unit also has the night, it is that unit's rest_after_night violation, not a cross-unit one.
      if (!night || nights.some((n) => n.unit === d.unit)) continue;
      out.push({
        kind: 'day_after_night', personId, date: nextDate, units: [night.unit, d.unit], codes: [night.code, d.code],
        message: `${d.code} (${d.unit}) dan po nočni ${night.code} (${night.unit})`,
      });
      break;
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.personId.localeCompare(b.personId));
}
