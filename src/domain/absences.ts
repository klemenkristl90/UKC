// Absences on a published schedule: which days get the absence code, which shifts drop out,
// and where coverage would fall below the minimum. Pure functions only.
import type { Absence, Assignment, CoverageRule, Holiday, ISODate, ShiftType } from './types';
import { addDays, isWeekend } from './dates';
import { isHoliday } from './holidays';
import { leaveBlock } from './leaveDays';
import { coverage } from './coverage';
import { shiftTypeMap } from './shiftTypes';

/** Absence type -> schedule code. 'OTHER' uses IZR (assumption: the department has no confirmed code for it). */
export const ABSENCE_CODE: Record<Absence['type'], string> = { LD: 'LD', SI: 'SI', KU: 'KU', BS: 'BS', 'ŠD': 'ŠD', OTHER: 'IZR' };

export function dateRange(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

export interface AbsenceImpact {
  /** Shifts of the person that fall into the period and drop out. */
  dropped: Assignment[];
  /** Rows to add: one absence code per affected day. */
  added: Assignment[];
  /** Days skipped because the month has no published schedule. */
  unpublishedDays: ISODate[];
  /** Coverage cells that end below the minimum because of the dropped shifts. */
  belowMin: { group: string; date: ISODate; before: number; after: number; min: number }[];
  next: Assignment[];
}

/**
 * Effect of an absence on the published schedule.
 * Assumption (matches the Excel sheets, not confirmed): the code is written on working days (Mon–Fri, no holiday)
 * and on every day where the person had a shift; days that already carry an absence code stay as they are.
 * `versionFor` returns the published version of the person's home unit for a day, or null when nothing is published.
 */
export function absenceImpact(
  absence: Pick<Absence, 'personId' | 'type' | 'from' | 'to'>,
  assignments: Assignment[],
  types: ShiftType[],
  rules: CoverageRule[],
  holidays: Holiday[],
  versionFor: (date: ISODate) => string | null,
): AbsenceImpact {
  const map = shiftTypeMap(types);
  const code = ABSENCE_CODE[absence.type];
  const dates = dateRange(absence.from, absence.to);
  const dropped: Assignment[] = [];
  const added: Assignment[] = [];
  const unpublishedDays: ISODate[] = [];
  for (const date of dates) {
    // Leave never lands on a weekend or holiday, even where the person had a shift (decision 24. 12. 2026).
    if (absence.type === 'LD' && leaveBlock(date, holidays)) continue;
    const rows = assignments.filter((a) => a.personId === absence.personId && a.date === date);
    if (rows.some((a) => map.get(a.code)?.kind === 'absence')) continue;
    const shifts = rows.filter((a) => map.get(a.code)?.kind !== 'absence');
    const workday = !isWeekend(date) && !isHoliday(date, holidays);
    if (!shifts.length && !workday) continue;
    const versionId = shifts[0]?.versionId ?? versionFor(date);
    if (!versionId) { unpublishedDays.push(date); continue; }
    dropped.push(...shifts);
    added.push({ id: `abs_${absence.personId}_${date}_${code}`, versionId, personId: absence.personId, date, code, source: 'manual' });
  }
  const droppedIds = new Set(dropped.map((a) => a.id));
  const next = [...assignments.filter((a) => !droppedIds.has(a.id)), ...added];
  const groups = [...new Set(dropped.map((a) => map.get(a.code)?.group).filter((g): g is string => !!g))];
  const days = [...new Set(dropped.map((a) => a.date))];
  const before = coverage(groups, days, assignments, types, rules, holidays);
  const after = coverage(groups, days, next, types, rules, holidays);
  const belowMin: AbsenceImpact['belowMin'] = [];
  for (const g of groups) {
    after[g].forEach((c, i) => {
      if (c.min !== null && c.count < c.min && c.count < before[g][i].count) {
        belowMin.push({ group: g, date: c.date, before: before[g][i].count, after: c.count, min: c.min });
      }
    });
  }
  return { dropped, added, unpublishedDays, belowMin, next };
}
