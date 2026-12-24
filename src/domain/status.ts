// Current leave and hours status of one person: opening balance (admin) + published schedule up to today.
import type { Assignment, Holiday, Person, ShiftType, YearMonth } from './types';
import { addMonths, isWeekend, monthDates } from './dates';
import { isHoliday } from './holidays';
import { HOURS_PER_WORKDAY, round1 } from './hours';
import { shiftTypeMap } from './shiftTypes';
import { leaveEntitlement, splitLeaveUse } from './leaveAllowance';

export interface CurrentStatus {
  /** First month counted (the opening month, or January of this year). */
  since: YearMonth;
  /** true = no opening balance entered: counted from the start of the year with 0 h and the full leave quota. */
  openingAssumed: boolean;
  /** Hours worked minus obligation, opening balance included, up to and including today. */
  hoursBalance: number;
  /** Hours (incl. absence credit) and obligation since `since`, for the explanation. */
  hours: number;
  /** Hours worked elsewhere since `since` (included in the balance). */
  elsewhere: number;
  obligation: number;
  leave: {
    start: number; used: number; remaining: number; planned: number; afterPlanned: number;
    /** Split of `start`: allocated days and the carry-over from the previous year (0 without the new fields). */
    allocated: number; carryOver: number; remainingCarry: number; remainingAllocated: number;
    /** true = "Dodeljen v 2027" / "Ostalo iz 2026" are in use. */
    split: boolean;
  };
}

/** `assignments` are the person's own published ones. Months are counted whole up to today, the current month pro rata. */
export function currentStatus(
  person: Pick<Person, 'employmentPct' | 'annualLeaveDays' | 'openingBalance' | 'leaveAllocated2027' | 'leaveCarryOver2026'>,
  assignments: Pick<Assignment, 'date' | 'code'>[],
  types: ShiftType[],
  holidays: Holiday[],
  today: string,
  /** Hours worked elsewhere ('ure drugje') of a month; the same figure the statistics use, so every balance agrees. */
  elsewhere?: (month: YearMonth) => number,
): CurrentStatus {
  const map = shiftTypeMap(types);
  const open = person.openingBalance;
  const since: YearMonth = open?.month ?? `${today.slice(0, 4)}-01`;
  const last = today.slice(0, 7);
  let hours = 0, obligation = 0, away = 0;
  // A month without a single entry for this person is a month they were not rostered here (another unit, a rotation):
  // it carries no obligation, otherwise the balance would sink by a whole month of hours.
  const rostered = new Set(assignments.map((a) => a.date.slice(0, 7)));
  for (let m = since; m <= last; m = addMonths(m, 1)) {
    if (elsewhere) away += elsewhere(m);
    if (!rostered.has(m)) continue;
    const days = monthDates(m).filter((d) => d <= today);
    obligation += days.filter((d) => !isWeekend(d) && !isHoliday(d, holidays)).length * HOURS_PER_WORKDAY * (person.employmentPct / 100);
  }
  for (const a of assignments) {
    if (a.date < `${since}-01` || a.date > today) continue;
    const t = map.get(a.code);
    if (t && t.kind !== 'other') hours += t.creditHours;
  }
  const ent = leaveEntitlement(person, Number(today.slice(0, 4)));
  // The two new fields, when entered, define the entitlement of the year; otherwise the opening balance / annual quota as before.
  const start = ent.split ? ent.available : open?.leaveDays ?? ent.available;
  const from = ent.split && `${today.slice(0, 4)}-01-01` > `${since}-01` ? `${today.slice(0, 4)}-01-01` : `${since}-01`;
  const ld = assignments.filter((a) => a.code === 'LD');
  const usedDates = ld.filter((a) => a.date >= from && a.date <= today).map((a) => a.date);
  const used = usedDates.length;
  const planned = ld.filter((a) => a.date > today && a.date.slice(0, 4) === today.slice(0, 4)).length;
  const use = splitLeaveUse(ent, usedDates, today);
  return {
    since, openingAssumed: !open, hours: round1(hours), elsewhere: round1(away), obligation: round1(obligation),
    hoursBalance: round1((open?.hours ?? 0) + hours + away - obligation),
    leave: {
      start, used, remaining: start - used - use.expiredCarry, planned, afterPlanned: start - used - planned - use.expiredCarry,
      allocated: ent.allocated, carryOver: ent.carryOver, remainingCarry: use.remainingCarry, remainingAllocated: use.remainingAllocated, split: ent.split,
    },
  };
}
