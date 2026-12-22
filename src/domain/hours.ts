import type { Assignment, Holiday, Person, ShiftType, TimeAdjustment, YearMonth } from './types';
import { isHoliday, workingDays } from './holidays';
import { isWeekend } from './dates';
import { shiftTypeMap } from './shiftTypes';

export const HOURS_PER_WORKDAY = 8;

/** Monthly obligation in hours: working days × 8 h × employment share. */
export function obligationHours(month: YearMonth, employmentPct: number, holidays: Holiday[]): number {
  return round1(workingDays(month, holidays) * HOURS_PER_WORKDAY * (employmentPct / 100));
}

export interface PersonMonthStats {
  shifts: number;
  absenceDays: number;
  hours: number;
  /** Hours worked outside the boards of the app (rotation, another department); part of the balance, not of `hours`. */
  elsewhere: number;
  obligation: number;
  balance: number;
  nights: number;
  weekendShifts: number;
  holidayShifts: number;
  unknownCodes: string[];
}

/**
 * One calculation for the whole app (replaces the Excel formulas):
 * hours = sum of creditHours of every shift and absence day; balance = hours + hours elsewhere − obligation.
 */
export function personMonthStats(
  person: Pick<Person, 'employmentPct'>,
  month: YearMonth,
  assignments: Pick<Assignment, 'date' | 'code'>[],
  types: ShiftType[],
  holidays: Holiday[],
  elsewhere = 0,
): PersonMonthStats {
  const map = shiftTypeMap(types);
  const s: PersonMonthStats = {
    shifts: 0, absenceDays: 0, hours: 0, elsewhere: round1(elsewhere), obligation: obligationHours(month, person.employmentPct, holidays),
    balance: 0, nights: 0, weekendShifts: 0, holidayShifts: 0, unknownCodes: [],
  };
  for (const a of assignments) {
    if (!a.date.startsWith(month)) continue;
    const t = map.get(a.code);
    if (!t) { s.unknownCodes.push(a.code); continue; }
    if (t.kind === 'other') continue;
    s.hours += t.creditHours;
    if (t.kind === 'absence') { s.absenceDays += 1; continue; }
    s.shifts += 1;
    if (t.isNight) s.nights += 1;
    if (isWeekend(a.date)) s.weekendShifts += 1;
    if (isHoliday(a.date, holidays)) s.holidayShifts += 1;
  }
  s.balance = round1(s.hours + s.elsewhere - s.obligation);
  return s;
}

/** Hours a person worked elsewhere in a month ("ure drugje"): the sum of the month's time adjustments. */
export function elsewhereHours(adjustments: Pick<TimeAdjustment, 'personId' | 'month' | 'hours'>[], personId: string, month: YearMonth): number {
  let n = 0;
  for (const a of adjustments) if (a.personId === personId && a.month === month) n += a.hours;
  return round1(n);
}

/** How many 12-hour shifts are still missing to reach the obligation. */
export function shiftsMissing(obligation: number, hoursSoFar: number, shiftHours = 12): number {
  return Math.max(0, Math.ceil((obligation - hoursSoFar) / shiftHours));
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
