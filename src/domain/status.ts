// Current leave and hours status of one person: opening balance (admin) + published schedule up to today.
import type { Assignment, Holiday, Person, ShiftType, YearMonth } from './types';
import { addMonths, isWeekend, monthDates } from './dates';
import { isHoliday } from './holidays';
import { HOURS_PER_WORKDAY, round1 } from './hours';
import { shiftTypeMap } from './shiftTypes';
import { DEFAULT_ANNUAL_LEAVE_DAYS } from './stats';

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
  leave: { start: number; used: number; remaining: number; planned: number; afterPlanned: number };
}

/** `assignments` are the person's own published ones. Months are counted whole up to today, the current month pro rata. */
export function currentStatus(
  person: Pick<Person, 'employmentPct' | 'annualLeaveDays' | 'openingBalance'>,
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
  const quota = person.annualLeaveDays ?? DEFAULT_ANNUAL_LEAVE_DAYS;
  const start = open?.leaveDays ?? quota;
  const ld = assignments.filter((a) => a.code === 'LD');
  const used = ld.filter((a) => a.date >= `${since}-01` && a.date <= today).length;
  const planned = ld.filter((a) => a.date > today && a.date.slice(0, 4) === today.slice(0, 4)).length;
  return {
    since, openingAssumed: !open, hours: round1(hours), elsewhere: round1(away), obligation: round1(obligation),
    hoursBalance: round1((open?.hours ?? 0) + hours + away - obligation),
    leave: { start, used, remaining: start - used, planned, afterPlanned: start - used - planned },
  };
}
