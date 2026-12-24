// Absences that people asked for in their SUBMITTED wishes, as schedule entries: leave (LD), education (SI), sick leave
// (BS) and use of hours (KU). Only 'must' wishes on working days, only into empty cells; nothing already entered is
// touched. The administrator applies them with one click, and the proposal does it as its first step.
import type { Holiday, ISODate, WishSubmission, WishType, YearMonth } from './types';
import { isWeekend } from './dates';
import { isHoliday } from './holidays';
import type { DayWish } from './scheduleWishes';

/** Wish type -> schedule code. */
export const WISH_ABSENCE_CODE: Partial<Record<WishType, string>> = { LD: 'LD', SI: 'SI', BS: 'BS', KU: 'KU' };

export interface WishEntry { personId: string; date: ISODate; code: string }
export interface WishEntriesResult {
  entries: WishEntry[];
  /** Asked-for absence days where something else is already entered (left as it is, for the administrator to decide). */
  occupied: (WishEntry & { has: string })[];
  /** People with absence wishes that were never submitted: nothing of theirs is entered. */
  notSubmitted: string[];
}

export function wishEntries(inp: {
  month: YearMonth;
  wishes: Map<string, Map<ISODate, DayWish[]>>;
  submissions: Pick<WishSubmission, 'personId' | 'month' | 'status'>[];
  existing: { personId: string; date: ISODate; code: string }[];
  holidays: Holiday[];
}): WishEntriesResult {
  const submitted = new Set(inp.submissions.filter((s) => s.month === inp.month && s.status === 'submitted').map((s) => s.personId));
  const has = new Map(inp.existing.map((e) => [`${e.personId}|${e.date}`, e.code]));
  const out: WishEntriesResult = { entries: [], occupied: [], notSubmitted: [] };
  for (const [personId, days] of inp.wishes) {
    for (const [date, list] of [...days].sort((a, b) => a[0].localeCompare(b[0]))) {
      const w = list.find((x) => x.priority === 'must' && !x.standing && WISH_ABSENCE_CODE[x.type]);
      if (!w || isWeekend(date) || isHoliday(date, inp.holidays)) continue;
      if (!submitted.has(personId)) { if (!out.notSubmitted.includes(personId)) out.notSubmitted.push(personId); continue; }
      const code = WISH_ABSENCE_CODE[w.type]!;
      const cur = has.get(`${personId}|${date}`);
      if (cur === undefined) out.entries.push({ personId, date, code });
      else if (cur !== code) out.occupied.push({ personId, date, code, has: cur });
    }
  }
  return out;
}
