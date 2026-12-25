// How many entries the proposal aims for per person. Rule (Klemen, 22. 12. 2026): everybody ends the month on a balance
// of 0 or as close as possible. That only holds for people whose hours are all on this board. Somebody who also works on
// another unit or rotates elsewhere shows a large minus here every month (those hours are not in the app yet), so for
// them the target is what they really worked on this board lately, never the full obligation.
import { addMonths } from './dates';
import { elsewhereHours, personMonthStats } from './hours';
import type { Assignment, Holiday, Person, ShiftType, TimeAdjustment, YearMonth } from './types';

/** A person counts as working elsewhere when the board left them more than this many hours short in the latest month. */
export const ELSEWHERE_HOURS = 36;
const SHIFT_HOURS = 12;

export interface TargetInput {
  month: YearMonth;
  people: Person[];
  /** Published rows of this board for the months before `month` (other months are ignored). */
  history: Pick<Assignment, 'personId' | 'date' | 'code'>[];
  /** Rows already entered for `month` (leave, education, fixed shifts). */
  existing: Pick<Assignment, 'personId' | 'date' | 'code'>[];
  types: ShiftType[];
  holidays: Holiday[];
  /** Hours worked elsewhere ("ure drugje"), any persons and months. A row for `month` makes the person's target exact. */
  elsewhere?: Pick<TimeAdjustment, 'personId' | 'month' | 'hours'>[];
  monthsBack?: number;
  /** What people asked for in their wishes (shifts per month, from–to). Clamps the aim; the balance stays visible to the scheduler. */
  wanted?: Map<string, { min?: number; max?: number }>;
}
export interface PersonTarget {
  personId: string;
  /** Entries to aim for, counting the ones already entered. */
  entries: number;
  /** 'balance' = filled up to a balance of 0; 'history' = works elsewhere too, average of the last months. */
  basis: 'balance' | 'history';
  /** The aim was moved by the person's own wish for a number of shifts. */
  byWish?: boolean;
}

export function scheduleTargets(inp: TargetInput): PersonTarget[] {
  const months = Array.from({ length: inp.monthsBack ?? 3 }, (_, i) => addMonths(inp.month, -(i + 1)));
  const byPerson = new Map<string, Pick<Assignment, 'personId' | 'date' | 'code'>[]>();
  for (const a of inp.history) { const l = byPerson.get(a.personId); if (l) l.push(a); else byPerson.set(a.personId, [a]); }
  const adj = inp.elsewhere ?? [];
  const base: PersonTarget[] = inp.people.map((p) => {
    const mine = byPerson.get(p.id) ?? [];
    const known = adj.some((a) => a.personId === p.id && a.month === inp.month);
    const past = months.map((m) => personMonthStats(p, m, mine.filter((a) => a.date.startsWith(m)), inp.types, inp.holidays)).filter((s) => s.shifts + s.absenceDays > 0);
    const now = personMonthStats(p, inp.month, inp.existing.filter((a) => a.personId === p.id), inp.types, inp.holidays, elsewhereHours(adj, p.id, inp.month));
    const already = now.shifts + now.absenceDays;
    // `past` counts this board only, on purpose: a rotation known for last month says the person is likely still away,
    // so without hours entered for `inp.month` the usual number of shifts here is the safer aim.
    // `past` is newest first. The latest month decides (a rotation may have started only then); the usual number of
    // shifts is the average of the months that were short in the same way.
    const shortMonths = past.filter((s) => s.balance < -ELSEWHERE_HOURS);
    if (!known && past.length && past[0].balance < -ELSEWHERE_HOURS) {
      const usual = Math.round(shortMonths.reduce((n, s) => n + s.shifts, 0) / shortMonths.length);
      return { personId: p.id, entries: Math.max(already, usual + now.absenceDays), basis: 'history' };
    }
    const missing = Math.max(0, Math.round(-now.balance / SHIFT_HOURS));
    return { personId: p.id, entries: already + missing, basis: 'balance' };
  });
  // A wish for a number of shifts moves the aim (assumption: the wish wins over the balance; the scheduler still sees the balance).
  return base.map((t) => {
    const w = inp.wanted?.get(t.personId);
    if (!w || (w.min == null && w.max == null)) return t;
    const person = inp.people.find((p) => p.id === t.personId)!;
    const now = personMonthStats(person, inp.month, inp.existing.filter((a) => a.personId === t.personId), inp.types, inp.holidays, elsewhereHours(inp.elsewhere ?? [], t.personId, inp.month));
    let shifts = t.entries - now.absenceDays;
    if (w.max != null) shifts = Math.min(shifts, w.max);
    if (w.min != null) shifts = Math.max(shifts, w.min);
    const entries = Math.max(0, shifts) + now.absenceDays;
    return entries === t.entries ? t : { ...t, entries, byWish: true };
  });
}
