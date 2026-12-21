// Pure rules for wishes ("Moj mesec"): standing-wish expansion, effective wishes per day,
// obligation counter, deadline state and the per-day summary for the admin.
import type {
  Assignment, Holiday, ISODate, MonthPeriod, Person, ScheduleVersion, ShiftType,
  StandingWish, Wish, WishSubmission, WishType, YearMonth,
} from './types';
import { isWeekend, monthDates, weekday } from './dates';
import { isHoliday, workingDays } from './holidays';
import { obligationHours, personMonthStats, round1, shiftsMissing } from './hours';

// ---------- wish type catalogue ----------

export interface WishTypeInfo {
  type: WishType;
  /** Short code shown in a calendar cell. */
  code: string;
  label: string;
  /** Colour family used by the UI and the schedule grid. */
  tone: 'want' | 'no' | 'free' | 'leave' | 'ext';
  defaultPriority: Wish['priority'];
}

export const WISH_TYPES: WishTypeInfo[] = [
  { type: 'WD', code: 'WD', label: 'Želim dan', tone: 'want', defaultPriority: 'nice' },
  { type: 'WN', code: 'WN', label: 'Želim noč', tone: 'want', defaultPriority: 'nice' },
  { type: 'X', code: 'X', label: 'Ne morem', tone: 'no', defaultPriority: 'must' },
  { type: 'XD', code: 'XD', label: 'Ne dan', tone: 'no', defaultPriority: 'must' },
  { type: 'XN', code: 'XN', label: 'Ne noč', tone: 'no', defaultPriority: 'must' },
  { type: 'F', code: 'F', label: 'Prosto prosim', tone: 'free', defaultPriority: 'nice' },
  { type: 'LD', code: 'LD', label: 'Dopust', tone: 'leave', defaultPriority: 'must' },
  { type: 'SI', code: 'SI', label: 'SI / izobraževanje', tone: 'leave', defaultPriority: 'must' },
  { type: 'EXT', code: 'EXT', label: 'Zunanja obveznost', tone: 'ext', defaultPriority: 'must' },
  { type: 'MENTOR', code: 'MD', label: 'Mentorski dan', tone: 'ext', defaultPriority: 'must' },
];
const INFO = new Map(WISH_TYPES.map((t) => [t.type, t]));
export function wishInfo(type: WishType): WishTypeInfo {
  return INFO.get(type) ?? WISH_TYPES[0];
}

// ---------- configurable assumptions ----------

export const WISH_ASSUMPTIONS = {
  /**
   * Hours credited for one day of leave (LD) or education (SI) in the obligation counter.
   * The old Excel counted 12 h per absence day; the HR system counts 8 h. Decided 21. 12. 2026: 8 h.
   */
  leaveHoursPerDay: 8,
  /** Leave entered on a weekend or public holiday does not use up a leave day. Not confirmed. */
  leaveOnWorkdaysOnly: true,
  /** A "weekends only" standing wish also applies to public holidays. Not confirmed. */
  standingWeekendIncludesHolidays: false,
  /** Standing wishes have no priority of their own; they are treated as this one. Not confirmed. */
  standingPriority: 'must' as Wish['priority'],
  assumption: true,
} as const;

// ---------- standing wishes ----------

export interface StandingOccurrence {
  date: ISODate;
  type: WishType;
  standingId: string;
  note?: string;
  /** The person switched this standing wish off for this day. */
  cancelled: boolean;
}

/** Does a standing wish fall on this date (ignoring per-day exceptions)? */
export function standingApplies(sw: Pick<StandingWish, 'weekday' | 'weekendOnly'>, date: ISODate, holidays: Holiday[]): boolean {
  if (sw.weekday !== null && sw.weekday !== weekday(date)) return false;
  if (sw.weekendOnly) {
    const holidayCounts = WISH_ASSUMPTIONS.standingWeekendIncludesHolidays && isHoliday(date, holidays);
    if (!isWeekend(date) && !holidayCounts) return false;
  }
  return true;
}

/** Expand a person's standing wishes into the days of a month (including the cancelled ones). */
export function expandStandingWishes(
  personId: string, month: YearMonth, standingWishes: StandingWish[], holidays: Holiday[],
): StandingOccurrence[] {
  const mine = standingWishes.filter((s) => s.personId === personId);
  const out: StandingOccurrence[] = [];
  for (const date of monthDates(month)) {
    for (const sw of mine) {
      if (!standingApplies(sw, date, holidays)) continue;
      out.push({
        date, type: sw.type, standingId: sw.id, note: sw.note,
        cancelled: (sw.exceptDates ?? []).includes(date),
      });
    }
  }
  return out;
}

/** Human text for a standing wish, e.g. "Ne noč · ob torkih". */
export function describeStanding(sw: Pick<StandingWish, 'weekday' | 'weekendOnly' | 'type'>): string {
  const days = ['ob ponedeljkih', 'ob torkih', 'ob sredah', 'ob četrtkih', 'ob petkih', 'ob sobotah', 'ob nedeljah'];
  const when = sw.weekday !== null ? days[sw.weekday] : sw.weekendOnly ? 'ob vikendih' : 'vsak dan';
  return `${wishInfo(sw.type).label} · ${when}`;
}

// ---------- effective wishes ----------

export interface EffectiveWish {
  personId: string;
  date: ISODate;
  type: WishType;
  priority: Wish['priority'];
  source: 'manual' | 'standing';
  altGroup?: string;
  from?: string;
  to?: string;
  label?: string;
  note?: string;
  wishId?: string;
  standingId?: string;
}

/**
 * What counts for one person and month: manually entered wishes, plus standing wishes on days
 * without a manual wish (a manual entry always wins on its day) and not cancelled for that day.
 * Sorted by date. Read by the schedule grid to colour cells.
 */
export function effectiveWishes(
  personId: string, month: YearMonth, wishes: Wish[], standingWishes: StandingWish[], holidays: Holiday[],
): EffectiveWish[] {
  const manual = wishes.filter((w) => w.personId === personId && w.date.startsWith(month));
  const manualDays = new Set(manual.map((w) => w.date));
  const out: EffectiveWish[] = manual.map((w) => ({
    personId, date: w.date, type: w.type, priority: w.priority, source: 'manual',
    altGroup: w.altGroup, from: w.from, to: w.to, label: w.label, note: w.note, wishId: w.id,
  }));
  for (const o of expandStandingWishes(personId, month, standingWishes, holidays)) {
    if (o.cancelled || manualDays.has(o.date)) continue;
    out.push({
      personId, date: o.date, type: o.type, priority: WISH_ASSUMPTIONS.standingPriority,
      source: 'standing', note: o.note, standingId: o.standingId,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.source === b.source ? 0 : a.source === 'manual' ? -1 : 1));
}

/** Groups of alternatives ("one of these days") with at least two days, lettered A, B, … by first date. */
export function altGroups(wishes: Pick<Wish, 'date' | 'altGroup' | 'type'>[]): { id: string; letter: string; dates: ISODate[]; type: WishType }[] {
  const map = new Map<string, { dates: ISODate[]; type: WishType }>();
  for (const w of [...wishes].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!w.altGroup) continue;
    const g = map.get(w.altGroup) ?? { dates: [], type: w.type };
    g.dates.push(w.date);
    map.set(w.altGroup, g);
  }
  return [...map.entries()]
    .filter(([, g]) => g.dates.length > 1)
    .sort((a, b) => a[1].dates[0].localeCompare(b[1].dates[0]))
    .map(([id, g], i) => ({ id, letter: String.fromCharCode(65 + (i % 26)), dates: g.dates, type: g.type }));
}

/** Inclusive list of dates between two days, in either order. */
export function dateRange(a: ISODate, b: ISODate): ISODate[] {
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  const out: ISODate[] = [];
  const [y, m, d] = lo.split('-').map(Number);
  for (let i = 0; i < 400; i++) {
    const t = new Date(Date.UTC(y, m - 1, d + i));
    const s = `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
    out.push(s);
    if (s >= hi) break;
  }
  return out;
}

/** Calendar rows starting on Monday; null = padding outside the month. */
export function calendarWeeks(month: YearMonth): (ISODate | null)[][] {
  const dates = monthDates(month);
  const cells: (ISODate | null)[] = [...Array(weekday(dates[0])).fill(null), ...dates];
  while (cells.length % 7) cells.push(null);
  const rows: (ISODate | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

// ---------- obligation counter ----------

export interface ObligationCounter {
  workingDays: number;
  /** Public holidays in the month (all) and those that fall on Monday–Friday. */
  holidays: number;
  holidaysOnWeekdays: number;
  obligation: number;
  leaveDays: number;
  educationDays: number;
  /** Hours credited for leave and education days. */
  absenceHours: number;
  /** Balance carried from the previous month's published schedule; null = no published schedule. */
  carryOver: number | null;
  /** Hours still to be covered by shifts. */
  remainingHours: number;
  shiftsMissing: number;
}

export function obligationCounter(input: {
  month: YearMonth;
  employmentPct: number;
  holidays: Holiday[];
  /** Effective wishes of the person for the month. */
  wishes: Pick<EffectiveWish, 'date' | 'type'>[];
  carryOver: number | null;
  leaveHoursPerDay?: number;
}): ObligationCounter {
  const { month, employmentPct, holidays, wishes, carryOver } = input;
  const perDay = input.leaveHoursPerDay ?? WISH_ASSUMPTIONS.leaveHoursPerDay;
  const inMonth = monthDates(month);
  const monthHolidays = inMonth.filter((d) => isHoliday(d, holidays));
  const countDays = (type: WishType) => new Set(
    wishes
      .filter((w) => w.type === type && w.date.startsWith(month))
      .filter((w) => !WISH_ASSUMPTIONS.leaveOnWorkdaysOnly || (!isWeekend(w.date) && !isHoliday(w.date, holidays)))
      .map((w) => w.date),
  ).size;
  const leaveDays = countDays('LD');
  const educationDays = countDays('SI');
  const absenceHours = (leaveDays + educationDays) * perDay;
  const obligation = obligationHours(month, employmentPct, holidays);
  const covered = absenceHours + (carryOver ?? 0);
  return {
    workingDays: workingDays(month, holidays),
    holidays: monthHolidays.length,
    holidaysOnWeekdays: monthHolidays.filter((d) => !isWeekend(d)).length,
    obligation, leaveDays, educationDays, absenceHours, carryOver,
    remainingHours: round1(obligation - covered),
    shiftsMissing: shiftsMissing(obligation, covered),
  };
}

/**
 * Balance (hours − obligation) of a person in a month from the published schedule:
 * for every unit the published version with the highest number. null when nothing is published.
 */
export function publishedBalance(
  person: Pick<Person, 'id' | 'employmentPct'>, month: YearMonth,
  versions: ScheduleVersion[], assignments: Assignment[], types: ShiftType[], holidays: Holiday[],
): number | null {
  const latest = new Map<string, ScheduleVersion>();
  for (const v of versions) {
    if (v.month !== month || v.status !== 'published') continue;
    const cur = latest.get(v.unit);
    if (!cur || v.number > cur.number) latest.set(v.unit, v);
  }
  if (!latest.size) return null;
  const ids = new Set([...latest.values()].map((v) => v.id));
  const mine = assignments.filter((a) => a.personId === person.id && ids.has(a.versionId));
  return personMonthStats(person, month, mine, types, holidays).balance;
}

// ---------- deadline and period state ----------

/** Whole days from `today` to `date` (negative = in the past). */
export function daysUntil(today: ISODate, date: ISODate): number {
  const t = (s: ISODate) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(date) - t(today)) / 86400000);
}

export type CollectState = 'open' | 'past_deadline' | 'locked' | 'closed' | 'none';

/**
 * open = wishes can be edited (status collecting and deadline not passed; the deadline day counts);
 * past_deadline = still collecting but the deadline passed; locked = admin locked the month;
 * closed = schedule already in draft or published; none = no period for the month.
 */
export function collectState(period: Pick<MonthPeriod, 'status' | 'wishDeadline'> | undefined, today: ISODate): CollectState {
  if (!period) return 'none';
  if (period.status === 'locked') return 'locked';
  if (period.status !== 'collecting') return 'closed';
  return today <= period.wishDeadline ? 'open' : 'past_deadline';
}

export function deadlineText(today: ISODate, deadline: ISODate): string {
  const n = daysUntil(today, deadline);
  if (n < 0) return 'rok je potekel';
  if (n === 0) return 'rok je danes';
  if (n === 1) return 'še 1 dan';
  if (n === 2) return 'še 2 dneva';
  return `še ${n} dni`;
}

// ---------- admin summary ----------

export interface DaySummary {
  date: ISODate;
  /** People who cannot take a day shift / a night shift on this date. */
  noDay: string[];
  noNight: string[];
  wantDay: string[];
  wantNight: string[];
  /** Leave or education (subset of noDay and noNight). */
  leave: string[];
}

const BLOCKS_DAY: WishType[] = ['X', 'XD', 'F', 'LD', 'SI', 'EXT'];
const BLOCKS_NIGHT: WishType[] = ['X', 'XN', 'F', 'LD', 'SI'];

/**
 * Per day: who is unavailable and who wants to work. People with "away the whole month" count as
 * unavailable every day. EXT blocks the day shift only (assumption); MENTOR is not counted.
 */
export function daySummary(
  month: YearMonth, personIds: string[], wishes: Wish[], standingWishes: StandingWish[],
  holidays: Holiday[], submissions: Pick<WishSubmission, 'personId' | 'month' | 'awayWholeMonth'>[],
): DaySummary[] {
  const byDate = new Map<ISODate, DaySummary>(
    monthDates(month).map((d) => [d, { date: d, noDay: [], noNight: [], wantDay: [], wantNight: [], leave: [] }]),
  );
  const add = (list: string[], id: string) => { if (!list.includes(id)) list.push(id); };
  for (const id of personIds) {
    const away = submissions.some((s) => s.personId === id && s.month === month && s.awayWholeMonth);
    if (away) {
      for (const s of byDate.values()) { add(s.noDay, id); add(s.noNight, id); }
      continue;
    }
    for (const w of effectiveWishes(id, month, wishes, standingWishes, holidays)) {
      const s = byDate.get(w.date);
      if (!s) continue;
      if (BLOCKS_DAY.includes(w.type)) add(s.noDay, id);
      if (BLOCKS_NIGHT.includes(w.type)) add(s.noNight, id);
      if (w.type === 'WD') add(s.wantDay, id);
      if (w.type === 'WN') add(s.wantNight, id);
      if (w.type === 'LD' || w.type === 'SI') add(s.leave, id);
    }
  }
  return [...byDate.values()];
}

/** Share of submitted (0–100, whole percent). */
export function submittedShare(personIds: string[], month: YearMonth, submissions: Pick<WishSubmission, 'personId' | 'month' | 'status'>[]): { submitted: number; total: number; pct: number } {
  const done = new Set(submissions.filter((s) => s.month === month && s.status === 'submitted').map((s) => s.personId));
  const submitted = personIds.filter((id) => done.has(id)).length;
  return { submitted, total: personIds.length, pct: personIds.length ? Math.round((submitted / personIds.length) * 100) : 0 };
}
