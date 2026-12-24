// Aggregations for "Moja statistika" and the fairness overview. Hours come from personMonthStats (hours.ts).
import { leaveEntitlement, splitLeaveUse } from './leaveAllowance';
import type { Assignment, Holiday, ISODate, Person, PersonCategory, ShiftType, YearMonth } from './types';
import { addDays, monthDates, weekday } from './dates';
import { isHoliday } from './holidays';
import { shiftTimes } from './mySchedule';
import { personMonthStats, round1, type PersonMonthStats } from './hours';
import { shiftTypeMap } from './shiftTypes';
import { isRostered } from './persons';

/** Assumption: annual leave quota when the person has none set. Not confirmed by the department. */
export { DEFAULT_ANNUAL_LEAVE_DAYS } from './leaveAllowance';
/** Assumption: a value above factor × category average counts as an outlier. Adjustable in the fairness view. */
export const DEFAULT_OUTLIER_FACTOR = 1.5;
/** Assumption: values below this count are never flagged (1 night against an average of 0.4 is noise). */
export const OUTLIER_MIN_COUNT = 2;

export interface MonthRow extends PersonMonthStats {
  month: YearMonth;
  /** Shift days per unit ('–' = code without a unit). */
  byUnit: Record<string, number>;
  /** Absence days per code (LD, BS, SI, ŠD, KU …). */
  absences: Record<string, number>;
}

const add = (rec: Record<string, number>, k: string, n = 1) => { rec[k] = (rec[k] ?? 0) + n; };

/** One row per month plus a total over the given months. `assignments` are the person's own. */
export function personPeriodStats(
  person: Pick<Person, 'employmentPct'>,
  months: YearMonth[],
  assignments: Pick<Assignment, 'date' | 'code'>[],
  types: ShiftType[],
  holidays: Holiday[],
  /** Hours worked elsewhere per month ("ure drugje"). */
  elsewhere?: Map<YearMonth, number>,
): { months: MonthRow[]; total: MonthRow } {
  const map = shiftTypeMap(types);
  const rows = months.map((month): MonthRow => {
    const mine = assignments.filter((a) => a.date.startsWith(month));
    const row: MonthRow = { ...personMonthStats(person, month, mine, types, holidays, elsewhere?.get(month) ?? 0), month, byUnit: {}, absences: {} };
    for (const a of mine) {
      const t = map.get(a.code);
      if (t?.kind === 'shift') add(row.byUnit, t.unit ?? '–');
      if (t?.kind === 'absence') add(row.absences, t.code);
    }
    return row;
  });
  const total: MonthRow = {
    month: '', shifts: 0, absenceDays: 0, hours: 0, elsewhere: 0, obligation: 0, balance: 0, nights: 0,
    weekendShifts: 0, holidayShifts: 0, unknownCodes: [], byUnit: {}, absences: {},
  };
  for (const r of rows) {
    total.shifts += r.shifts; total.absenceDays += r.absenceDays; total.hours += r.hours; total.elsewhere += r.elsewhere;
    total.obligation += r.obligation; total.nights += r.nights; total.weekendShifts += r.weekendShifts;
    total.holidayShifts += r.holidayShifts; total.unknownCodes.push(...r.unknownCodes);
    for (const [k, n] of Object.entries(r.byUnit)) add(total.byUnit, k, n);
    for (const [k, n] of Object.entries(r.absences)) add(total.absences, k, n);
  }
  total.obligation = round1(total.obligation);
  total.hours = round1(total.hours);
  total.elsewhere = round1(total.elsewhere);
  total.balance = round1(total.hours + total.elsewhere - total.obligation);
  return { months: rows, total };
}

export interface LeaveBalance {
  /** Allocated days of the year (annual quota; for 2027 "Dodeljen v 2027"). */
  quota: number;
  /** Carry-over from the previous year (2027: "Ostalo iz 2026"); 0 without the new fields. */
  carryOver: number;
  /** quota + carryOver */
  available: number;
  used: number;
  /** available - used */
  remaining: number;
  /** Days left of the carry-over and of the allocated days (the carry-over is used first). */
  remainingCarry: number;
  remainingAllocated: number;
  quotaAssumed: boolean;
}

/** Annual leave: entitlement, LD days in the published schedule of the year, and what is left. */
export function leaveBalance(person: Pick<Person, 'annualLeaveDays' | 'leaveAllocated2027' | 'leaveCarryOver2026'>, year: number, assignments: Pick<Assignment, 'date' | 'code'>[], today?: string): LeaveBalance {
  const ent = leaveEntitlement(person, year);
  const dates = assignments.filter((a) => a.code === 'LD' && a.date.startsWith(`${year}-`)).map((a) => a.date);
  const use = splitLeaveUse(ent, dates, today);
  const used = dates.length;
  return {
    quota: ent.allocated, carryOver: ent.carryOver, available: ent.available, used, remaining: ent.available - used - use.expiredCarry,
    remainingCarry: use.remainingCarry, remainingAllocated: use.remainingAllocated, quotaAssumed: ent.assumed,
  };
}

export type FairnessMetric = 'nights' | 'weekendShifts' | 'holidayShifts';
export const FAIRNESS_METRICS: FairnessMetric[] = ['nights', 'weekendShifts', 'holidayShifts'];

export interface FairnessRow {
  personId: string;
  category: PersonCategory;
  employmentPct: number;
  shifts: number;
  hours: number;
  balance: number;
  nights: number;
  weekendShifts: number;
  holidayShifts: number;
  /** Counts divided by the employment share (value per full-time equivalent). */
  norm: Record<FairnessMetric, number>;
  /** Normalised value above factor × category average. */
  outlier: Record<FairnessMetric, boolean>;
}
export interface CategoryAverage {
  category: PersonCategory;
  /** People with at least one shift in the period: the sample the average is taken over. */
  n: number;
  /** Average of the normalised values. */
  norm: Record<FairnessMetric, number>;
  balance: number;
  hours: number;
}

/**
 * Fairness table for a period. Counts are normalised to the employment share (nights ÷ share),
 * averaged per category over people with at least one shift, and flagged when above factor × average.
 */
export function fairness(
  persons: Person[],
  months: YearMonth[],
  assignments: Pick<Assignment, 'personId' | 'date' | 'code'>[],
  types: ShiftType[],
  holidays: Holiday[],
  factor = DEFAULT_OUTLIER_FACTOR,
): { rows: FairnessRow[]; averages: CategoryAverage[] } {
  const byPerson = new Map<string, Pick<Assignment, 'date' | 'code'>[]>();
  for (const a of assignments) byPerson.set(a.personId, [...(byPerson.get(a.personId) ?? []), a]);
  const rows = persons.filter(isRostered).map((p): FairnessRow => {
    const t = personPeriodStats(p, months, byPerson.get(p.id) ?? [], types, holidays).total;
    const share = p.employmentPct > 0 ? p.employmentPct / 100 : 1;
    return {
      personId: p.id, category: p.category, employmentPct: p.employmentPct, shifts: t.shifts, hours: t.hours,
      balance: t.balance, nights: t.nights, weekendShifts: t.weekendShifts, holidayShifts: t.holidayShifts,
      norm: { nights: round1(t.nights / share), weekendShifts: round1(t.weekendShifts / share), holidayShifts: round1(t.holidayShifts / share) },
      outlier: { nights: false, weekendShifts: false, holidayShifts: false },
    };
  });
  const averages: CategoryAverage[] = [];
  for (const category of [...new Set(rows.map((r) => r.category))]) {
    const sample = rows.filter((r) => r.category === category && r.shifts > 0);
    const mean = (f: (r: FairnessRow) => number) => (sample.length ? round1(sample.reduce((s, r) => s + f(r), 0) / sample.length) : 0);
    const avg: CategoryAverage = {
      category, n: sample.length, balance: mean((r) => r.balance), hours: mean((r) => r.hours),
      norm: { nights: mean((r) => r.norm.nights), weekendShifts: mean((r) => r.norm.weekendShifts), holidayShifts: mean((r) => r.norm.holidayShifts) },
    };
    averages.push(avg);
    for (const r of sample) {
      for (const m of FAIRNESS_METRICS) {
        r.outlier[m] = sample.length > 1 && r[m] >= OUTLIER_MIN_COUNT && avg.norm[m] > 0 && r.norm[m] > factor * avg.norm[m];
      }
    }
  }
  return { rows, averages };
}

// ---------- one month of one person ----------

export interface MonthDay {
  date: ISODate;
  /** 0 = Monday. */
  weekday: number;
  code: string;
  name: string;
  kind: ShiftType['kind'];
  isNight: boolean;
  weekend: boolean;
  holiday: boolean;
  /** 'hh:mm–hh:mm' of a shift with times, otherwise ''. */
  time: string;
  /** Unit of the shift ('' when the code has none). */
  unit: string;
}

export interface WeekRow {
  /** Monday of the week. */
  start: ISODate;
  dayShifts: number;
  nightShifts: number;
  absenceDays: number;
}

export interface MonthDetail {
  month: YearMonth;
  row: MonthRow;
  /** Every day of the month with a code, in date order. */
  days: MonthDay[];
  /** Calendar weeks (Monday first) that overlap the month; days outside the month are null. */
  calendar: (ISODate | null)[][];
  weeks: WeekRow[];
  /** Number of days per code, most frequent first. */
  byCode: [string, number][];
}

/**
 * The whole picture of one person in one month: the summary row (personMonthStats via personPeriodStats),
 * every day with a code, the calendar weeks and shifts per week. Assignments are the person's own.
 */
export function personMonthDetail(
  person: Pick<Person, 'employmentPct'>,
  month: YearMonth,
  assignments: Pick<Assignment, 'date' | 'code'>[],
  types: ShiftType[],
  holidays: Holiday[],
): MonthDetail {
  const map = shiftTypeMap(types);
  const row = personPeriodStats(person, [month], assignments, types, holidays).months[0];
  const days: MonthDay[] = assignments.filter((a) => a.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date)).map((a) => {
    const t = map.get(a.code);
    const times = t?.kind === 'shift' ? shiftTimes(t, a.date, holidays) : null;
    return {
      date: a.date, weekday: weekday(a.date), code: a.code, name: t?.name ?? a.code, kind: t?.kind ?? 'other', isNight: !!t?.isNight,
      weekend: weekday(a.date) >= 5, holiday: isHoliday(a.date, holidays),
      time: times ? `${times.start}–${times.end}` : '', unit: t?.unit ?? '',
    };
  });
  const dates = monthDates(month);
  const calendar: (ISODate | null)[][] = [];
  let week: (ISODate | null)[] = Array.from({ length: weekday(dates[0]) }, () => null);
  for (const d of dates) {
    week.push(d);
    if (week.length === 7) { calendar.push(week); week = []; }
  }
  if (week.length) calendar.push([...week, ...Array.from({ length: 7 - week.length }, () => null)]);
  const weeks: WeekRow[] = calendar.map((w) => {
    const first = w.find((d): d is ISODate => !!d)!;
    const mine = days.filter((d) => w.includes(d.date));
    return {
      start: addDays(first, -weekday(first)),
      dayShifts: mine.filter((d) => d.kind === 'shift' && !d.isNight).length,
      nightShifts: mine.filter((d) => d.kind === 'shift' && d.isNight).length,
      absenceDays: mine.filter((d) => d.kind === 'absence').length,
    };
  });
  const counts: Record<string, number> = {};
  for (const d of days) add(counts, d.code);
  return { month, row, days, calendar, weeks, byCode: Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) };
}

/**
 * Month the statistics open on: the current month when it is published and the person has days in it,
 * otherwise the latest published month up to the current one, otherwise the latest published month.
 */
export function defaultStatsMonth(published: YearMonth[], currentMonth: YearMonth, hasDays: (m: YearMonth) => boolean = () => true): YearMonth | undefined {
  const sorted = [...published].sort();
  const upTo = sorted.filter((m) => m <= currentMonth);
  return [...upTo].reverse().find(hasDays) ?? upTo[upTo.length - 1] ?? sorted[sorted.length - 1];
}

export interface PersonFacts {
  workDays: number;
  /** Longest run of consecutive days with a shift. */
  longestStreak: { days: number; from: ISODate } | null;
  /** Weekday (0 = Monday) with the most shifts. */
  busiestWeekday: { weekday: number; count: number } | null;
  /** Most frequent shift code. */
  topCode: { code: string; count: number } | null;
  nightShare: number;
  /** Colleagues who most often had the same shift code on the same day (not the whole schedule: top 3 only). */
  topCoworkers: { personId: string; count: number }[];
  /** Weekends (Sat+Sun pair) without any shift. */
  freeWeekends: number;
  /** Month with the most shifts. */
  busiestMonth: { month: YearMonth; count: number } | null;
  /** Longest run of days without a shift between two shifts. */
  longestBreak: { days: number; from: ISODate } | null;
  /** How many different colleagues shared a shift with this person. */
  distinctCoworkers: number;
  /** Average number of shifts in a month that has any. */
  perMonth: number;
  /** Weekday (0 = Monday) with the fewest shifts. */
  quietestWeekday: { weekday: number; count: number } | null;
}

/** Fun facts about one person from the published schedule. `all` = everybody's assignments in the same period. */
export function personFacts(
  personId: string,
  all: Pick<Assignment, 'personId' | 'date' | 'code'>[],
  types: ShiftType[],
): PersonFacts {
  const map = shiftTypeMap(types);
  const mine = all.filter((a) => a.personId === personId && map.get(a.code)?.kind === 'shift');
  const dates = [...new Set(mine.map((a) => a.date))].sort();
  let best: PersonFacts['longestStreak'] = null, run = 0, runFrom = '';
  dates.forEach((d, i) => {
    if (i > 0 && addDays(dates[i - 1], 1) === d) run += 1; else { run = 1; runFrom = d; }
    if (!best || run > best.days) best = { days: run, from: runFrom };
  });
  const wd = new Array<number>(7).fill(0);
  const codes: Record<string, number> = {};
  let nights = 0;
  for (const a of mine) { wd[weekday(a.date)] += 1; codes[a.code] = (codes[a.code] ?? 0) + 1; if (map.get(a.code)?.isNight) nights += 1; }
  const bw = wd.indexOf(Math.max(...wd));
  const tc = Object.entries(codes).sort((x, y) => y[1] - x[1])[0];
  const co: Record<string, number> = {};
  const byKey = new Map<string, string[]>();
  for (const a of all) if (map.get(a.code)?.kind === 'shift') byKey.set(`${a.date}|${a.code}`, [...(byKey.get(`${a.date}|${a.code}`) ?? []), a.personId]);
  for (const a of mine) for (const o of byKey.get(`${a.date}|${a.code}`) ?? []) if (o !== personId) co[o] = (co[o] ?? 0) + 1;
  const have = new Set(dates);
  const sats = new Set<string>();
  const first = dates[0], lastD = dates[dates.length - 1];
  let free = 0;
  if (first && lastD) for (let d = first; d <= lastD; d = addDays(d, 1)) if (weekday(d) === 5) { sats.add(d); if (!have.has(d) && !have.has(addDays(d, 1))) free += 1; }
  const perMonthCount: Record<string, number> = {};
  for (const a of mine) perMonthCount[a.date.slice(0, 7)] = (perMonthCount[a.date.slice(0, 7)] ?? 0) + 1;
  const bm = Object.entries(perMonthCount).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
  let gap: PersonFacts['longestBreak'] = null;
  for (let i = 1; i < dates.length; i += 1) {
    const days = Math.round((Date.parse(`${dates[i]}T00:00:00Z`) - Date.parse(`${dates[i - 1]}T00:00:00Z`)) / 86400000) - 1;
    if (days > 0 && (!gap || days > gap.days)) gap = { days, from: addDays(dates[i - 1], 1) };
  }
  const qw = wd.indexOf(Math.min(...wd));
  return {
    busiestMonth: bm ? { month: bm[0], count: bm[1] } : null,
    longestBreak: gap,
    distinctCoworkers: Object.keys(co).length,
    perMonth: Object.keys(perMonthCount).length ? Math.round((mine.length / Object.keys(perMonthCount).length) * 10) / 10 : 0,
    quietestWeekday: mine.length ? { weekday: qw, count: wd[qw] } : null,
    workDays: dates.length, longestStreak: best,
    busiestWeekday: mine.length ? { weekday: bw, count: wd[bw] } : null,
    topCode: tc ? { code: tc[0], count: tc[1] } : null,
    nightShare: mine.length ? Math.round((nights / mine.length) * 100) : 0,
    topCoworkers: Object.entries(co).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([id, count]) => ({ personId: id, count })),
    freeWeekends: free,
  };
}
