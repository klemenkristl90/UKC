// Pure rules for wishes ("Moj mesec"): standing-wish expansion, effective wishes per day,
// obligation counter, deadline state and the per-day summary for the admin.
import type {
  Assignment, Holiday, ISODate, MonthPeriod, Person, ScheduleVersion, ShiftType,
  StandingWish, Wish, WishSnapshotItem, WishSubmission, WishType, YearMonth,
} from './types';
import { dayOf, isWeekend, monthDates, weekday } from './dates';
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
  { type: 'SI', code: 'SI', label: 'Izobraževanje (SI)', tone: 'leave', defaultPriority: 'must' },
  { type: 'BS', code: 'BS', label: 'Bolniška', tone: 'leave', defaultPriority: 'must' },
  { type: 'KU', code: 'KU', label: 'Koriščenje ur', tone: 'leave', defaultPriority: 'must' },
  { type: 'EXT', code: 'EXT', label: 'Zunanja obveznost', tone: 'ext', defaultPriority: 'must' },
  { type: 'MENTOR', code: 'MD', label: 'Mentorski dan', tone: 'ext', defaultPriority: 'must' },
];
const INFO = new Map(WISH_TYPES.map((t) => [t.type, t]));
/** A stored wish row that the screens can show: known type and a real calendar date. Anything else is ignored. */
export function isValidWish(w: { type?: unknown; date?: unknown } | null | undefined): boolean {
  if (!w || typeof w.type !== 'string' || !INFO.has(w.type as WishType) || typeof w.date !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(w.date);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function wishInfo(type: WishType): WishTypeInfo {
  return INFO.get(type) ?? WISH_TYPES[0];
}

// ---------- configurable assumptions ----------

export const WISH_ASSUMPTIONS = {
  /**
   * Hours credited for one day of leave (LD), education (SI) or sick leave (BS) in the obligation counter.
   * Moj mesec counts every entry as a 12-hour shift (07-19, 19-07), leave included (decision of 21. 12. 2026).
   * The statistics still credit absence days with 8 h.
   */
  leaveHoursPerDay: 12,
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
  pick?: number;
  noConsecutive?: boolean;
  from?: string;
  to?: string;
  label?: string;
  note?: string;
  wishId?: string;
  standingId?: string;
  /** Manual wish that is also carried into the next month. */
  recurring?: boolean;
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
    altGroup: w.altGroup, pick: w.pick, noConsecutive: w.noConsecutive, from: w.from, to: w.to, label: w.label, note: w.note, wishId: w.id, recurring: w.recurring,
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

/** Where a submission stands for the person: draft, submitted, seen by the scheduler, confirmed. */
export type SubmissionProgress = 'none' | 'draft' | 'submitted' | 'seen' | 'confirmed';
export function submissionProgress(sub: Pick<WishSubmission, 'status' | 'seenAt' | 'confirmedAt'> | undefined): SubmissionProgress {
  if (!sub) return 'none';
  if (sub.status !== 'submitted') return 'draft';
  return sub.confirmedAt ? 'confirmed' : sub.seenAt ? 'seen' : 'submitted';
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
  sickDays: number;
  /** Hours credited for leave, education and sick-leave days. */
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
  const sickDays = countDays('BS');
  const absenceHours = (leaveDays + educationDays + sickDays) * perDay;
  const obligation = obligationHours(month, employmentPct, holidays);
  const covered = absenceHours + (carryOver ?? 0);
  return {
    workingDays: workingDays(month, holidays),
    holidays: monthHolidays.length,
    holidaysOnWeekdays: monthHolidays.filter((d) => !isWeekend(d)).length,
    obligation, leaveDays, educationDays, sickDays, absenceHours, carryOver,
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
  /** Leave, education or sick leave (subset of noDay and noNight). */
  leave: string[];
}

const BLOCKS_DAY: WishType[] = ['X', 'XD', 'F', 'LD', 'SI', 'BS', 'EXT'];
const BLOCKS_NIGHT: WishType[] = ['X', 'XN', 'F', 'LD', 'SI', 'BS'];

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
      if (w.type === 'LD' || w.type === 'SI' || w.type === 'BS') add(s.leave, id);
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

// ---------- editing rules: lock after submission, deadline, "remove all" ----------

export interface WishEditRules {
  /** The calendar accepts changes (month collecting, before the deadline, not submitted). */
  canEdit: boolean;
  /** "Odkleni in uredi": submitted, and the deadline day has not passed. */
  canUnlock: boolean;
  /** After the deadline or when the month is locked: only a message to the admin. */
  canRequestChange: boolean;
  /** "Odstrani vse": only while the wishes are still a draft (never submitted-and-locked). */
  canRemoveAll: boolean;
}

/**
 * Who may change what in "Moj mesec". The deadline day still counts as open (see collectState).
 * An unlocked submission has status 'draft' again, so it is editable but cannot be unlocked twice.
 */
export function wishEditRules(
  period: Pick<MonthPeriod, 'status' | 'wishDeadline'> | undefined,
  submission: Pick<WishSubmission, 'status'> | undefined,
  today: ISODate,
): WishEditRules {
  const state = collectState(period, today);
  const submitted = submission?.status === 'submitted';
  return {
    canEdit: state === 'open' && !submitted,
    canUnlock: state === 'open' && submitted,
    canRequestChange: state === 'past_deadline' || state === 'locked',
    canRemoveAll: state === 'open' && !submitted,
  };
}

/** Manual wishes of a person in a month (ids), what "Odstrani vse" deletes; standing wishes are not touched. */
export function manualWishIds(wishes: Pick<Wish, 'id' | 'personId' | 'date'>[], personId: string, month: YearMonth): string[] {
  return wishes.filter((w) => w.personId === personId && w.date.startsWith(month)).map((w) => w.id);
}

// ---------- change summary after an unlock ----------

/** Snapshot of the manual wishes of a person in a month, sorted by date. */
export function snapshotWishes(wishes: Wish[], personId: string, month: YearMonth): WishSnapshotItem[] {
  return wishes
    .filter((w) => w.personId === personId && w.date.startsWith(month))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((w) => {
      const item: WishSnapshotItem = { date: w.date, type: w.type };
      if (w.type === 'EXT') {
        if (w.label) item.label = w.label;
        if (w.from) item.from = w.from;
        if (w.to) item.to = w.to;
      }
      return item;
    });
}

export interface WishDiff {
  added: WishSnapshotItem[];
  removed: WishSnapshotItem[];
  changed: { before: WishSnapshotItem; after: WishSnapshotItem }[];
}

const sameItem = (a: WishSnapshotItem, b: WishSnapshotItem) =>
  a.type === b.type && (a.label ?? '') === (b.label ?? '') && (a.from ?? '') === (b.from ?? '') && (a.to ?? '') === (b.to ?? '');

/** Differences per day between two snapshots (one wish per day). */
export function diffWishes(before: WishSnapshotItem[], after: WishSnapshotItem[]): WishDiff {
  const b = new Map(before.map((w) => [w.date, w]));
  const a = new Map(after.map((w) => [w.date, w]));
  const diff: WishDiff = { added: [], removed: [], changed: [] };
  for (const [date, w] of a) {
    const old = b.get(date);
    if (!old) diff.added.push(w);
    else if (!sameItem(old, w)) diff.changed.push({ before: old, after: w });
  }
  for (const [date, w] of b) if (!a.has(date)) diff.removed.push(w);
  diff.added.sort((x, y) => x.date.localeCompare(y.date));
  diff.removed.sort((x, y) => x.date.localeCompare(y.date));
  diff.changed.sort((x, y) => x.after.date.localeCompare(y.after.date));
  return diff;
}

export const wishDiffCount = (d: WishDiff) => d.added.length + d.removed.length + d.changed.length;

const dayLabel = (date: ISODate) => `${dayOf(date)}. ${Number(date.slice(5, 7))}.`;
const itemLabel = (w: WishSnapshotItem) => (w.type === 'EXT' && w.label ? w.label : wishInfo(w.type).label);

/** Short Slovenian summary, at most `max` items (default 6), then "in še N sprememb". Empty string = no changes. */
export function summarizeWishDiff(diff: WishDiff, max = 6): string {
  const lines: { date: ISODate; text: string }[] = [
    ...diff.added.map((w) => ({ date: w.date, text: `dodano ${dayLabel(w.date)} ${itemLabel(w)}` })),
    ...diff.removed.map((w) => ({ date: w.date, text: `odstranjeno ${dayLabel(w.date)} ${itemLabel(w)}` })),
    ...diff.changed.map((c) => ({ date: c.after.date, text: `spremenjeno ${dayLabel(c.after.date)} ${itemLabel(c.before)} → ${itemLabel(c.after)}` })),
  ].sort((x, y) => x.date.localeCompare(y.date));
  if (!lines.length) return '';
  const shown = lines.slice(0, max).map((l) => l.text);
  const rest = lines.length - shown.length;
  if (rest > 0) shown.push(`in še ${rest} ${rest === 1 ? 'sprememba' : rest === 2 ? 'spremembi' : rest <= 4 ? 'spremembe' : 'sprememb'}`);
  return shown.join('; ');
}
