// Where annual leave (LD) may be entered. Decision 24. 12. 2026: never on a Saturday, Sunday or public holiday.
// One helper for every entry point (wishes, requests, schedule, free text) and for the server.
import type { Holiday, ISODate } from './types';
import { isWeekend } from './dates';
import { isHoliday, slovenianHolidays } from './holidays';

export type LeaveBlock = 'weekend' | 'holiday';

export const LEAVE_BLOCK_TEXT: Record<LeaveBlock, string> = {
  weekend: 'dopusta ni mogoče vpisati na soboto ali nedeljo',
  holiday: 'dopusta ni mogoče vpisati na praznik',
};
export const LEAVE_BLOCK_SHORT = 'Dopusta ni mogoče vpisati na soboto, nedeljo ali praznik.';

/** Why leave cannot be entered on `date`, or null when it can. */
export function leaveBlock(date: ISODate, holidays: Holiday[]): LeaveBlock | null {
  if (isWeekend(date)) return 'weekend';
  if (isHoliday(date, holidays)) return 'holiday';
  return null;
}

/** Same rule without a holiday list (server): holidays are computed from the year. */
export function leaveBlockAuto(date: ISODate): LeaveBlock | null {
  return leaveBlock(date, slovenianHolidays(Number(date.slice(0, 4))));
}

/** Splits dates into those leave may be entered on and those it is skipped on (with the reason). */
export function splitLeaveDays(dates: ISODate[], holidays: Holiday[]): { allowed: ISODate[]; skipped: { date: ISODate; reason: LeaveBlock }[] } {
  const allowed: ISODate[] = [];
  const skipped: { date: ISODate; reason: LeaveBlock }[] = [];
  for (const d of dates) {
    const reason = leaveBlock(d, holidays);
    if (reason) skipped.push({ date: d, reason }); else allowed.push(d);
  }
  return { allowed, skipped };
}

/** Every day from..to (at most 400). */
function eachDay(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end && out.length < 400; t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/**
 * A leave request over from..to: weekend days and holidays inside the range are skipped (they do not count), the rest
 * is entered. Only a request with no working day at all is refused; returns the reason, or null when it is fine.
 */
export function leaveRangeProblem(from: ISODate, to: ISODate, holidays?: Holiday[]): string | null {
  const days = eachDay(from, to);
  if (!days.length) return null;
  const ok = days.some((d) => !(holidays ? leaveBlock(d, holidays) : leaveBlockAuto(d)));
  return ok ? null : `${LEAVE_BLOCK_SHORT} V izbranem obdobju ni nobenega delovnega dne.`;
}
