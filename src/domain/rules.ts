// Hard rules checked on a set of assignments of one person or a whole schedule.
import type { Assignment, ShiftType } from './types';
import { addDays } from './dates';
import { shiftTypeMap } from './shiftTypes';

export interface RuleViolation {
  rule: 'double_booking' | 'rest_after_night';
  personId: string;
  date: string;
  message: string;
}

type A = Pick<Assignment, 'personId' | 'date' | 'code'>;

/**
 * - double_booking: more than one entry for a person on the same day (also across units).
 * - rest_after_night: a shift on the day after a night shift (absences are allowed).
 */
export function checkRules(assignments: A[], types: ShiftType[]): RuleViolation[] {
  const map = shiftTypeMap(types);
  const out: RuleViolation[] = [];
  const byPersonDay = new Map<string, A[]>();
  for (const a of assignments) {
    const k = `${a.personId}|${a.date}`;
    byPersonDay.set(k, [...(byPersonDay.get(k) ?? []), a]);
  }
  for (const [k, list] of byPersonDay) {
    const [personId, date] = k.split('|');
    if (list.length > 1) {
      out.push({ rule: 'double_booking', personId, date, message: `Dve izmeni isti dan: ${list.map((a) => a.code).join(' + ')}` });
    }
    const night = list.find((a) => map.get(a.code)?.isNight);
    if (night) {
      const next = byPersonDay.get(`${personId}|${addDays(date, 1)}`) ?? [];
      const clash = next.find((a) => { const t = map.get(a.code); return t?.kind === 'shift' && !t.isNight; });
      if (clash) {
        out.push({ rule: 'rest_after_night', personId, date: clash.date, message: `${clash.code} dan po nočni ${night.code}` });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** assumption: true. The longest run of shifts on consecutive days that is still fine (the proposal uses the same number). */
export const MAX_CONSECUTIVE_SHIFTS = 4;

export interface RunWarning { personId: string; date: string; run: number; message: string; }

/**
 * Advisory only (not a hard rule, does not block publishing): a person with more than `max` shifts on consecutive days.
 * One warning per run, at the first day over the limit.
 */
export function checkConsecutive(assignments: A[], types: ShiftType[], max = MAX_CONSECUTIVE_SHIFTS): RunWarning[] {
  const map = shiftTypeMap(types);
  const days = new Map<string, Set<string>>();
  for (const a of assignments) {
    if (map.get(a.code)?.kind !== 'shift') continue;
    const set = days.get(a.personId) ?? new Set<string>();
    set.add(a.date);
    days.set(a.personId, set);
  }
  const out: RunWarning[] = [];
  for (const [personId, set] of days) {
    for (const date of [...set].sort()) {
      if (set.has(addDays(date, -1))) continue; // not the start of a run
      let n = 0;
      let d = date;
      while (set.has(d)) { n++; if (n === max + 1) out.push({ personId, date: d, run: 0, message: '' }); d = addDays(d, 1); }
      if (n > max) { const w = out[out.length - 1]; w.run = n; w.message = `${n} izmen zapored (priporočeno največ ${max})`; }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
