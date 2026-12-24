import { describe, expect, it } from 'vitest';
import type { Assignment, Person } from './types';
import { DEFAULT_SHIFT_TYPES as T } from './shiftTypes';
import { DEFAULT_COVERAGE_RULES as R } from './coverage';
import { slovenianHolidays } from './holidays';
import { evaluateSwap, simulateSwap, type SwapContext } from './swaps';
import { absenceImpact, dateRange } from './absences';
import { rankReplacements } from './replacements';
import { fairness, leaveBalance, personPeriodStats, personMonthDetail, defaultStatsMonth } from './stats';
import { changeLines, opFromCells } from './swaps';
import { hasPendingSick, overlappingReport, shiftKey } from './sick';

const H = slovenianHolidays(2027);
const person = (id: string, independent = true, pct = 100, extra: Partial<Person> = {}): Person => ({
  id, firstName: id, lastName: '', displayName: id, email: `${id}@demo.invalid`,
  category: independent ? 'specialist' : 'specializant', employmentPct: pct, units: ['EZB', 'EZP', 'POD'],
  independent, active: true, ...extra,
});
const as = (personId: string, day: number, code: string): Assignment => ({
  id: `as_${personId}_${day}`, versionId: 'v1', personId, date: `2027-01-${String(day).padStart(2, '0')}`, code, source: 'import',
});
const d = (day: number) => `2027-01-${String(day).padStart(2, '0')}`;
const ctx = (assignments: Assignment[], persons: Person[]): SwapContext => ({ assignments, persons, types: T, rules: R, holidays: H });

describe('swaps', () => {
  const persons = [person('A'), person('B'), person('C'), person('Z', false)];
  const base = [as('A', 12, 'BD1'), as('B', 13, 'BD1'), as('C', 12, 'BD2'), as('C', 13, 'BD2'), as('B', 11, 'BN1'), as('Z', 14, 'BD1'), as('C', 14, 'BD2')];

  it('simulates a 1:1 swap by exchanging the people and marks the rows as swap', () => {
    const sim = simulateSwap(base, { type: 'swap', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'C', toDate: d(13), toCode: 'BD2' });
    expect(sim.ok).toBe(true);
    expect(sim.removedIds).toEqual(['as_A_12', 'as_C_13']);
    expect(sim.added.map((a) => [a.personId, a.date, a.code, a.source])).toEqual([['C', d(12), 'BD1', 'swap'], ['A', d(13), 'BD2', 'swap']]);
    expect(sim.next).toHaveLength(base.length);
  });
  it('fails when the shift is no longer in the schedule or the counterpart is missing', () => {
    expect(simulateSwap(base, { type: 'takeover', requesterId: 'A', fromDate: d(20), fromCode: 'BD1', counterpartId: 'B' }).ok).toBe(false);
    expect(simulateSwap(base, { type: 'market', requesterId: 'A', fromDate: d(12), fromCode: 'BD1' }).ok).toBe(false);
    expect(simulateSwap(base, { type: 'swap', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'B', toDate: d(13), toCode: 'BN1' }).ok).toBe(false);
  });
  it('reports a like-for-like swap as clean (the admin still confirms it)', () => {
    // C (BD2 on 12 and 13) cannot be used: pick a clean pair. A 12 BD1 <-> B 13 BD1 would put B on the day after a night.
    const clean = [as('A', 12, 'BD1'), as('C', 15, 'BD1')];
    const e = evaluateSwap({ type: 'swap', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'C', toDate: d(15), toCode: 'BD1' }, ctx(clean, persons));
    expect(e.decision).toBe('clean');
    expect(e.reasons).toEqual([]);
  });
  it('blocks a day shift on the day after a night', () => {
    const e = evaluateSwap({ type: 'swap', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'B', toDate: d(13), toCode: 'BD1' }, ctx(base, persons));
    expect(e.decision).toBe('blocked');
    expect(e.violations.map((v) => [v.rule, v.personId])).toEqual([['rest_after_night', 'B']]);
  });
  it('blocks double booking on a takeover', () => {
    const e = evaluateSwap({ type: 'takeover', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'C' }, ctx(base, persons));
    expect(e.decision).toBe('blocked');
    expect(e.violations[0].rule).toBe('double_booking');
  });
  it('does not count violations that existed before the swap', () => {
    const dirty = [as('A', 12, 'BD1'), as('B', 11, 'BN1'), as('B', 12, 'BD2'), as('C', 20, 'BD1')];
    const e = evaluateSwap({ type: 'swap', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'C', toDate: d(20), toCode: 'BD1' }, ctx(dirty, persons));
    expect(e.decision).toBe('clean');
  });
  it('flags a change of team composition for the admin', () => {
    // Z (not independent) takes A's shift on the 12th; C stays as the independent doctor in group BD.
    const e = evaluateSwap({ type: 'takeover', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'Z' }, ctx(base, persons));
    expect(e.decision).toBe('review');
    expect(e.compositionChanges).toEqual([{ group: 'BD', date: d(12), before: 2, after: 1 }]);
    expect(e.coverageChanges).toEqual([]);
  });
  it('stays clean when an independent doctor replaces a non-independent one', () => {
    const e = evaluateSwap({ type: 'takeover', requesterId: 'Z', fromDate: d(14), fromCode: 'BD1', counterpartId: 'A' }, ctx(base, persons));
    expect(e.decision).toBe('clean');
    expect(e.compositionChanges).toEqual([{ group: 'BD', date: d(14), before: 1, after: 2 }]);
  });
  it('blocks a takeover that leaves a non-independent doctor alone', () => {
    const solo = [as('A', 16, 'BN1')];
    const e = evaluateSwap({ type: 'takeover', requesterId: 'A', fromDate: d(16), fromCode: 'BN1', counterpartId: 'Z' }, ctx(solo, persons));
    expect(e.decision).toBe('blocked');
    expect(e.violations[0].rule).toBe('needs_supervisor');
  });
  it('blocks a shift outside the units of the person', () => {
    const limited = [person('A'), person('B', true, 100, { units: ['EZB'] })];
    const e = evaluateSwap({ type: 'takeover', requesterId: 'A', fromDate: d(12), fromCode: 'PA1D', counterpartId: 'B' }, ctx([as('A', 12, 'PA1D')], limited));
    expect(e.violations.map((v) => v.rule)).toEqual(['unit']);
  });
});

describe('absences', () => {
  it('lists the days of a range', () => expect(dateRange(d(30), '2027-02-01')).toEqual([d(30), d(31), '2027-02-01']));
  it('replaces shifts with the absence code and reports coverage below the minimum', () => {
    // 21 Jan 2027 is a Thursday, 23 and 24 the weekend: leave is never written there (decision 24. 12. 2026), even over a shift.
    const list = [as('A', 21, 'PA1D'), as('A', 22, 'BN1'), as('B', 22, 'BN2'), as('A', 24, 'BD1'), as('B', 24, 'BD2'), as('A', 25, 'LD')];
    const i = absenceImpact({ personId: 'A', type: 'LD', from: d(21), to: d(25) }, list, T, R, H, () => 'v1');
    expect(i.dropped.map((a) => a.code)).toEqual(['PA1D', 'BN1']);
    expect(i.added.map((a) => a.date)).toEqual([d(21), d(22)]);
    expect(i.added.every((a) => a.code === 'LD')).toBe(true);
    expect(i.belowMin).toEqual([
      { group: 'PA1D', date: d(21), before: 1, after: 0, min: 1 },
      { group: 'BN', date: d(22), before: 2, after: 1, min: 2 },
    ]);
    expect(i.next.filter((a) => a.personId === 'A' && a.date !== d(24)).map((a) => a.code)).toEqual(['LD', 'LD', 'LD']);
    // The shift on the weekend stays; another absence type still follows the old rule (a shift day is covered).
    expect(i.next.find((a) => a.personId === 'A' && a.date === d(24))?.code).toBe('BD1');
    const bs = absenceImpact({ personId: 'A', type: 'BS', from: d(23), to: d(24) }, list, T, R, H, () => 'v1');
    expect(bs.added.map((a) => a.date)).toEqual([d(24)]);
  });
  it('skips days of a month without a published schedule', () => {
    const i = absenceImpact({ personId: 'A', type: 'SI', from: '2027-02-01', to: '2027-02-02' }, [], T, R, H, () => null);
    expect(i.added).toEqual([]);
    expect(i.unpublishedDays).toHaveLength(2);
  });
});

describe('replacement candidates', () => {
  const persons = [person('SICK'), person('FREE_LOW'), person('FREE_HIGH'), person('BUSY'), person('AFTER_NIGHT'), person('AWAY'),
    person('JUNIOR', false), person('OFF', true, 100, { active: false }), person('OTHER_UNIT', true, 100, { units: ['EZP'] })];
  // SICK's BD1 on the 12th has already been replaced by BS.
  const list = [as('SICK', 12, 'BS'), as('BUSY', 12, 'POD'), as('AFTER_NIGHT', 11, 'BN1'), as('AWAY', 12, 'LD'),
    as('FREE_HIGH', 4, 'BD1'), as('FREE_HIGH', 5, 'BD1'), as('FREE_HIGH', 6, 'BD1')];
  const rank = (code: string, extra: Assignment[] = []) => rankReplacements({ date: d(12), code, absentPersonId: 'SICK' }, persons, [...list, ...extra], T, H);

  it('puts free people who work this month first, then lowest balance, and explains why the others cannot', () => {
    const r = rank('BD1');
    // FREE_HIGH has shifts this month, FREE_LOW none: the one who works goes first (sim finding C11).
    expect(r.filter((c) => c.eligible).map((c) => c.personId)).toEqual(['FREE_HIGH', 'FREE_LOW']);
    expect(r.find((c) => c.personId === 'FREE_LOW')?.worksThisMonth).toBe(false);
    const why = Object.fromEntries(r.filter((c) => !c.eligible).map((c) => [c.personId, c.blockers.join(';')]));
    expect(why.BUSY).toContain('že dela');
    expect(why.AFTER_NIGHT).toContain('dan po nočni');
    expect(why.AWAY).toContain('odsoten');
    expect(why.JUNIOR).toContain('nesamostojen');
    expect(why.OTHER_UNIT).toContain('ne dela v enoti EZB');
    expect(r.some((c) => c.personId === 'OFF' || c.personId === 'SICK')).toBe(false);
  });
  it('a binding wish on the day (cannot, no nights) makes the person ineligible', () => {
    const w = [{ personId: 'FREE_HIGH', date: d(12), type: 'X' as const, priority: 'must' as const }, { personId: 'FREE_LOW', date: d(12), type: 'XN' as const, priority: 'must' as const }];
    const day = rankReplacements({ date: d(12), code: 'BD1', absentPersonId: 'SICK' }, persons, list, T, H, w);
    expect(day.find((c) => c.personId === 'FREE_HIGH')?.eligible).toBe(false);
    expect(day.find((c) => c.personId === 'FREE_LOW')?.eligible).toBe(true);
    const night = rankReplacements({ date: d(12), code: 'BN1', absentPersonId: 'SICK' }, persons, list, T, H, w);
    expect(night.find((c) => c.personId === 'FREE_LOW')?.blockers.join()).toContain('ima željo');
  });
  it('accepts a non-independent doctor when an independent one stays on the shift', () => {
    const r = rank('BD1', [as('BUSY', 13, 'BD2'), { ...as('OTHER_UNIT', 12, 'BD3') }]);
    expect(r.find((c) => c.personId === 'JUNIOR')?.eligible).toBe(true);
    // Same category as the absent specialist ranks before the specializant.
    expect(r.filter((c) => c.eligible).map((c) => c.personId)).toEqual(['FREE_HIGH', 'FREE_LOW', 'JUNIOR']);
  });
  it('allows a night after a night but not a night before a day shift', () => {
    const r = rank('BN1', [as('FREE_LOW', 13, 'BD1')]);
    expect(r.find((c) => c.personId === 'AFTER_NIGHT')?.eligible).toBe(true);
    expect(r.find((c) => c.personId === 'FREE_LOW')?.blockers[0]).toContain('naslednji dan ima dnevno');
  });
});

describe('stats', () => {
  const mine = [as('A', 1, 'BN1'), as('A', 9, 'BD1'), as('A', 11, 'PAN'), as('A', 13, 'LD'), as('A', 14, 'LD'), as('A', 20, 'SI'), as('A', 26, 'POD')];
  it('sums a period and splits days by unit and absences by code', () => {
    const s = personPeriodStats({ employmentPct: 100 }, ['2027-01', '2027-02'], mine, T, H);
    expect(s.months[0].byUnit).toEqual({ EZB: 2, EZP: 1, POD: 1 });
    expect(s.months[0].absences).toEqual({ LD: 2, SI: 1 });
    expect(s.total.hours).toBe(72);
    expect(s.total.nights).toBe(2);
    expect(s.total.holidayShifts).toBe(1);
    expect(s.total.weekendShifts).toBe(1);
    // January 160 h + February 2027 (19 working days) 152 h.
    expect(s.total.obligation).toBe(312);
    expect(s.total.balance).toBe(72 - 312);
  });
  it('computes the leave balance with the default quota marked as assumed', () => {
    expect(leaveBalance({}, 2027, mine)).toMatchObject({ quota: 25, carryOver: 0, available: 25, used: 2, remaining: 23, quotaAssumed: true });
    expect(leaveBalance({ annualLeaveDays: 30 }, 2027, mine)).toMatchObject({ quota: 30, remaining: 28, quotaAssumed: false });
  });
  it('normalises to the employment share and flags outliers within the category', () => {
    const persons = [person('A'), person('B'), person('C'), person('HALF', true, 50), person('IDLE'), person('Z', false)];
    const nights = (id: string, days: number[]) => days.map((x) => as(id, x, 'BN1'));
    const list = [...nights('A', [4, 6]), ...nights('B', [5, 7]), ...nights('C', [11, 13]), ...nights('HALF', [12, 14, 18, 20]), ...nights('Z', [19])];
    const f = fairness(persons, ['2027-01'], list, T, H, 1.5);
    const avg = f.averages.find((a) => a.category === 'specialist')!;
    // IDLE has no shifts and is not part of the sample: (2 + 2 + 2 + 8) / 4.
    expect(avg.n).toBe(4);
    expect(avg.norm.nights).toBe(3.5);
    const half = f.rows.find((r) => r.personId === 'HALF')!;
    expect(half.norm.nights).toBe(8);
    expect(half.outlier.nights).toBe(true);
    expect(f.rows.find((r) => r.personId === 'A')!.outlier.nights).toBe(false);
    // A single person in a category is never an outlier.
    expect(f.rows.find((r) => r.personId === 'Z')!.outlier.nights).toBe(false);
    // With a higher threshold nobody is flagged.
    expect(fairness(persons, ['2027-01'], list, T, H, 3).rows.some((r) => r.outlier.nights)).toBe(false);
  });
});

describe('people who are not on rosters', () => {
  const head = person('HEAD', true, 100, { rostered: false });
  const pending = person('NEW', true, 100, { active: false });

  it('are never offered as replacement candidates (not even for a code without a unit)', () => {
    const list = rankReplacements({ date: d(12), code: 'ADM', absentPersonId: 'A' }, [person('A'), person('B'), head, pending], [], T, H);
    expect(list.map((c) => c.personId)).toEqual(['B']);
  });

  it('are left out of the fairness table and the category averages', () => {
    const { rows } = fairness([person('A'), head, pending], ['2027-01'], [as('A', 12, 'BN1')], T, H);
    expect(rows.map((r) => r.personId)).toEqual(['A']);
  });
});

describe('period totals', () => {
  it('rounds summed hours (fractional credit hours do not leave float noise)', () => {
    const types = T.map((t) => (t.code === 'BD-8' ? { ...t, creditHours: 8.1 } : t));
    const rows = [1, 2, 3].map((n) => ({ date: `2027-0${n}-05`, code: 'BD-8' }));
    const { total } = personPeriodStats({ employmentPct: 100 }, ['2027-01', '2027-02', '2027-03'], rows, types, H);
    expect(total.hours).toBe(24.3);
  });
});

describe('swap grid helpers', () => {
  it('a second cell with a shift is a 1:1 swap, an empty second cell is a takeover', () => {
    const first = { personId: 'A', date: d(12), code: 'BD1' };
    const swap = opFromCells(first, { personId: 'C', date: d(15), code: 'BD2' });
    expect(swap).toMatchObject({ type: 'swap', requesterId: 'A', counterpartId: 'C', toDate: d(15), toCode: 'BD2' });
    const take = opFromCells(first, { personId: 'C', date: d(12) });
    expect(take).toMatchObject({ type: 'takeover', requesterId: 'A', counterpartId: 'C' });
    expect(take.toCode).toBeUndefined();
  });
  it('lists who gives and who gets which shift', () => {
    const lines = changeLines({ type: 'swap', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'C', toDate: d(15), toCode: 'BD2' });
    expect(lines).toEqual([
      { personId: 'A', gives: { date: d(12), code: 'BD1' }, gets: { date: d(15), code: 'BD2' } },
      { personId: 'C', gives: { date: d(15), code: 'BD2' }, gets: { date: d(12), code: 'BD1' } },
    ]);
    const take = changeLines({ type: 'takeover', requesterId: 'A', fromDate: d(12), fromCode: 'BD1', counterpartId: 'C' });
    expect(take).toEqual([{ personId: 'A', gives: { date: d(12), code: 'BD1' } }, { personId: 'C', gets: { date: d(12), code: 'BD1' } }]);
  });
});

describe('sick reports', () => {
  const r = { personId: 'A', from: d(12), to: d(14), status: 'reported' as const };
  it('marks only days of open reports as pending', () => {
    expect(hasPendingSick([r], 'A', d(13))).toBe(true);
    expect(hasPendingSick([r], 'A', d(15))).toBe(false);
    expect(hasPendingSick([r], 'B', d(13))).toBe(false);
    expect(hasPendingSick([{ ...r, status: 'confirmed' }], 'A', d(13))).toBe(false);
  });
  it('finds an overlapping open report of the same person', () => {
    expect(overlappingReport([r], 'A', d(14), d(16))).toBe(r);
    expect(overlappingReport([r], 'A', d(15), d(16))).toBeUndefined();
  });
  it('keys a shift by day and code', () => expect(shiftKey({ date: d(12), code: 'BD1' })).toBe(`${d(12)}|BD1`));
});

describe('one month of one person', () => {
  // January 2027: Fri 1 is a holiday (New Year), 2 and 3 are the weekend.
  const mine = [as('A', 1, 'BN1'), as('A', 4, 'BD1'), as('A', 5, 'PA1D'), as('A', 9, 'POD'), as('A', 11, 'LD'), as('A', 12, 'BS'), as('A', 13, 'SV'), as('A', 20, 'BN1'), as('A', 21, 'BN2')];
  const m = personMonthDetail({ employmentPct: 100 }, '2027-01', [...mine, { date: '2027-02-02', code: 'BD1' }], T, H);
  it('uses personMonthStats: shift 12 h, absence 8 h', () => {
    expect(m.row.shifts).toBe(6);
    expect(m.row.absenceDays).toBe(3);
    expect(m.row.hours).toBe(6 * 12 + 3 * 8);
    expect(m.row.nights).toBe(3);
    expect(m.row.absences).toEqual({ LD: 1, BS: 1, SV: 1 });
    expect(m.row.balance).toBe(m.row.hours - m.row.obligation);
  });
  it('lists the days of the month only, with weekday, times and unit', () => {
    expect(m.days).toHaveLength(9);
    expect(m.days[0]).toMatchObject({ date: '2027-01-01', weekday: 4, holiday: true, isNight: true, time: '19:00–07:00', unit: 'EZB' });
    expect(m.days.find((x) => x.code === 'BS')).toMatchObject({ kind: 'absence', time: '' });
    expect(m.days.find((x) => x.code === 'BD1')).toMatchObject({ weekday: 0, weekend: false });
  });
  it('builds Monday-first calendar weeks and shifts per week', () => {
    expect(m.calendar[0]).toEqual([null, null, null, null, '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(m.calendar.every((w) => w.length === 7)).toBe(true);
    expect(m.calendar.flat().filter(Boolean)).toHaveLength(31);
    expect(m.weeks.reduce((n, w) => n + w.dayShifts + w.nightShifts, 0)).toBe(6);
    expect(m.weeks.reduce((n, w) => n + w.absenceDays, 0)).toBe(3);
    expect(m.weeks[0]).toMatchObject({ start: '2026-12-28', nightShifts: 1 });
    expect(m.byCode[0]).toEqual(['BN1', 2]);
  });
  it('opens on the current month when published, else the latest published month before it', () => {
    expect(defaultStatsMonth(['2026-12', '2027-01'], '2026-12')).toBe('2026-12');
    expect(defaultStatsMonth(['2026-12', '2027-01'], '2027-01', (x) => x !== '2027-01')).toBe('2026-12');
    expect(defaultStatsMonth(['2026-12', '2027-01'], '2026-11')).toBe('2027-01');
    expect(defaultStatsMonth([], '2026-12')).toBeUndefined();
  });
});

import { currentStatus } from './status';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
describe('currentStatus', () => {
  const types = DEFAULT_SHIFT_TYPES.map((t) => ({ ...t, id: t.code }));
  const asg = [{ date: '2026-12-01', code: 'BD1' }, { date: '2026-12-02', code: 'LD' }, { date: '2026-12-30', code: 'LD' }];
  it('uses opening balance and counts planned leave separately', () => {
    const s = currentStatus({ employmentPct: 100, openingBalance: { month: '2026-12', leaveDays: 10, hours: 5 } }, asg, types, [], '2026-12-04');
    expect(s.leave).toMatchObject({ start: 10, used: 1, remaining: 9, planned: 1, afterPlanned: 8, split: false, carryOver: 0 });
    // 12 h + 8 h (LD) − 4 working days × 8 h + 5 h opening
    expect(s.hoursBalance).toBe(5 + 20 - 32);
    expect(s.openingAssumed).toBe(false);
  });
  it('assumes full quota from January without opening balance', () => {
    const s = currentStatus({ employmentPct: 100 }, [], types, [], '2026-02-02');
    expect(s.leave.remaining).toBe(25);
    expect(s.openingAssumed).toBe(true);
  });
});
