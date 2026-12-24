// The 8 proposals from the 2024-2026 wishes analysis (24. 12. 2026): status, alternatives, partial days, number of shifts, unmet wishes.
import { describe, expect, it } from 'vitest';
import { proposeSchedule } from './autoSchedule';
import { DEFAULT_COVERAGE_RULES } from './coverage';
import { monthDates } from './dates';
import { extBlocks, unmetWishes, wishViolation, type DayWish } from './scheduleWishes';
import { scheduleTargets } from './scheduleTargets';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
import type { Person } from './types';
import { submissionProgress } from './wishes';
import { parseWishText } from './wishText';

const person = (id: string): Person => ({ id, firstName: id, lastName: '', displayName: id, email: '', category: 'specialist', employmentPct: 100, units: ['EZB'], independent: true, active: true });
const people = Array.from({ length: 12 }, (_, i) => person(`P${String(i + 1).padStart(2, '0')}`));
const dates = monthDates('2027-02');
const base = { month: '2027-02', dates, people, existing: [], wishes: new Map<string, Map<string, DayWish[]>>(), types: DEFAULT_SHIFT_TYPES, rules: DEFAULT_COVERAGE_RULES, holidays: [], groups: ['BD', 'BN'], unit: 'EZB' };
const day = DEFAULT_SHIFT_TYPES.find((t) => t.code === 'BD1')!;
const night = DEFAULT_SHIFT_TYPES.find((t) => t.code === 'BN1')!;
const ext = (from?: string, to?: string): DayWish => ({ type: 'EXT', priority: 'must', standing: false, ...(from ? { from } : {}), ...(to ? { to } : {}) });

describe('status of a submission', () => {
  it('goes draft, submitted, seen, confirmed', () => {
    expect(submissionProgress(undefined)).toBe('none');
    expect(submissionProgress({ status: 'draft' })).toBe('draft');
    expect(submissionProgress({ status: 'submitted' })).toBe('submitted');
    expect(submissionProgress({ status: 'submitted', seenAt: 'x' })).toBe('seen');
    expect(submissionProgress({ status: 'submitted', seenAt: 'x', confirmedAt: 'y' })).toBe('confirmed');
  });
});

describe('work elsewhere with an end time (partial day)', () => {
  it('a morning obligation blocks the day shift but not the night', () => {
    expect(extBlocks(ext('07:00', '13:00'), false)).toBe(true);
    expect(extBlocks(ext('07:00', '13:00'), true)).toBe(false);
    expect(extBlocks(ext(undefined, '13:00'), true)).toBe(false);
    expect(extBlocks(ext(), false)).toBe(true);
    expect(extBlocks(ext(), true)).toBe(true);
  });
  it('is a hard violation only for the shift it blocks', () => {
    expect(wishViolation([ext('07:00', '13:00')], day)?.hard).toBe(true);
    expect(wishViolation([ext('07:00', '13:00')], night)).toBeNull();
  });
  it('the proposal gives a night after a morning obligation but never a day shift', () => {
    const day10 = '2027-02-10';
    const wishes = new Map([['P01', new Map([[day10, [ext(undefined, '13:00')]]])]]);
    const r = proposeSchedule({ ...base, wishes });
    const mine = r.edits.find((e) => e.rowId === 'P01' && e.colId === day10);
    expect(mine === undefined || mine.value.startsWith('BN')).toBe(true);
  });
});

describe('"N out of these days" in the proposal', () => {
  it('gives the person the asked number of nights from the group, not in a row', () => {
    const group = ['2027-02-10', '2027-02-11', '2027-02-12', '2027-02-17'];
    const w: DayWish = { type: 'WN', priority: 'nice', standing: false, altGroup: 'g1', pick: 2, noConsecutive: true };
    const wishes = new Map([['P01', new Map(group.map((d) => [d, [w]]))]]);
    const r = proposeSchedule({ ...base, wishes });
    const got = group.filter((d) => r.edits.some((e) => e.rowId === 'P01' && e.colId === d && e.value.startsWith('BN')));
    const unmet = unmetWishes({ dates, people: ['P01'], wishes, entries: r.edits.map((e) => ({ personId: e.rowId, date: e.colId, code: e.value })), types: DEFAULT_SHIFT_TYPES });
    expect(unmet.filter((u) => u.personId === 'P01' && /izmed|zaporedn/.test(u.message))).toEqual([]);
    expect(got.length).toBeGreaterThanOrEqual(2);
  });
});

describe('wishes the schedule did not satisfy', () => {
  const wishes = new Map([['P01', new Map<string, DayWish[]>([
    ['2027-02-03', [{ type: 'X', priority: 'must', standing: false }]],
    ['2027-02-04', [{ type: 'WN', priority: 'nice', standing: false }]],
    ['2027-02-10', [{ type: 'WN', priority: 'nice', standing: false, altGroup: 'a', pick: 2 }]],
    ['2027-02-11', [{ type: 'WN', priority: 'nice', standing: false, altGroup: 'a', pick: 2 }]],
    ['2027-02-12', [{ type: 'WN', priority: 'nice', standing: false, altGroup: 'a', pick: 2 }]],
  ])]]);
  it('lists a broken must wish first, then unmet soft wishes and short alternatives', () => {
    const entries = [{ personId: 'P01', date: '2027-02-03', code: 'BD1' }, { personId: 'P01', date: '2027-02-10', code: 'BN1' }];
    const u = unmetWishes({ dates, people: ['P01'], wishes, entries, types: DEFAULT_SHIFT_TYPES });
    expect(u[0]).toMatchObject({ hard: true, date: '2027-02-03' });
    expect(u.some((x) => x.date === '2027-02-04' && !x.hard)).toBe(true);
    expect(u.some((x) => x.date === '2027-02-10' && /2 od 3/.test(x.message))).toBe(true);
  });
  it('is empty when everything is given', () => {
    const entries = [{ personId: 'P01', date: '2027-02-04', code: 'BN1' }, { personId: 'P01', date: '2027-02-10', code: 'BN1' }, { personId: 'P01', date: '2027-02-12', code: 'BN1' }];
    expect(unmetWishes({ dates, people: ['P01'], wishes, entries, types: DEFAULT_SHIFT_TYPES })).toEqual([]);
  });
});

describe('number of shifts wished', () => {
  const t = (wanted?: Map<string, { min?: number; max?: number }>) => scheduleTargets({ month: '2027-02', people: [person('A')], history: [], existing: [], types: DEFAULT_SHIFT_TYPES, holidays: [], wanted })[0];
  it('moves the aim into the range', () => {
    const plain = t().entries;
    expect(t(new Map([['A', { max: plain - 3 }]])).entries).toBe(plain - 3);
    expect(t(new Map([['A', { min: plain + 2 }]])).entries).toBe(plain + 2);
    expect(t(new Map([['A', { min: 1, max: plain + 5 }]])).entries).toBe(plain);
  });
});

describe('free text understands the new fields', () => {
  const m = (s: string) => parseWishText(s, '2027-02', []);
  it('"2x izmed" gives one group with a count, "nista zapored" the flag', () => {
    const r = m('rada bi 2x nočno izmed 10., 13., 14. nista zapored');
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ type: 'WN', pick: 2, noConsecutive: true });
    expect(r.items[0].dates).toEqual(['2027-02-10', '2027-02-13', '2027-02-14']);
  });
  it('"A ali B" is one of the days', () => {
    expect(m('dnevno 10. ali 13.').items[0]).toMatchObject({ type: 'WD', pick: 1 });
  });
  it('a count that does not fit the days is reported, not guessed', () => {
    const r = m('3x nočno izmed 10., 13.');
    expect(r.items).toHaveLength(0);
    expect(r.unknown).toHaveLength(1);
  });
  it('the number of shifts in the month', () => {
    expect(m('vsaj 12 izmen').wantedShifts).toMatchObject({ min: 12 });
    expect(m('piši me 15x').wantedShifts).toMatchObject({ min: 15, max: 15 });
    expect(m('12-15 izmen').wantedShifts).toMatchObject({ min: 12, max: 15 });
    expect(m('največ 14 izmen').wantedShifts).toMatchObject({ max: 14 });
    expect(m('vsaj 1x:').wantedShifts).toBeUndefined();
  });
  it('days that name another month are offered for that month', () => {
    const r = m('ne morem 5.3. in 6.3.');
    expect(r.items).toHaveLength(0);
    expect(r.otherMonthItems?.[0].month).toBe('2027-03');
    expect(r.otherMonthItems?.[0].items[0].dates).toEqual(['2027-03-05', '2027-03-06']);
  });
  it('a weekday rule with "kot vedno" can be saved as a standing wish', () => {
    expect(m('kot vedno brez nočne ob četrtkih').items[0]).toMatchObject({ type: 'XN', standingWeekdays: [3] });
    expect(m('brez nočne ob četrtkih').items[0].standingWeekdays).toBeUndefined();
  });
});
