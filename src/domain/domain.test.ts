import { describe, expect, it } from 'vitest';
import { slovenianHolidays, workingDays, easterSunday } from './holidays';
import { obligationHours, personMonthStats, shiftsMissing } from './hours';
import { coverage, DEFAULT_COVERAGE_RULES } from './coverage';
import { DEFAULT_SHIFT_TYPES, normalizeCode } from './shiftTypes';
import { monthDates, weekday } from './dates';

const h26 = slovenianHolidays(2026), h27 = slovenianHolidays(2027);

describe('holidays and working days', () => {
  it('computes Easter', () => {
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
  });
  it('December 2026 has 22 working days (176 h), as the Excel balance uses', () => {
    expect(workingDays('2026-12', h26)).toBe(22);
    expect(obligationHours('2026-12', 100, h26)).toBe(176);
    expect(obligationHours('2026-12', 70, h26)).toBe(123.2);
    expect(obligationHours('2026-12', 20, h26)).toBe(35.2);
  });
  it('January 2027 has 20 working days', () => {
    expect(workingDays('2027-01', h27)).toBe(20);
  });
  it('weekday is Monday-based', () => expect(weekday('2027-01-01')).toBe(4));
});

describe('hours', () => {
  it('credits 12 h per shift and 8 h per absence day', () => {
    const s = personMonthStats({ employmentPct: 100 }, '2027-01',
      [{ date: '2027-01-02', code: 'BN1' }, { date: '2027-01-04', code: 'LD' }, { date: '2027-01-05', code: 'BD1' }],
      DEFAULT_SHIFT_TYPES, h27);
    expect(s.hours).toBe(32);
    expect(s.shifts).toBe(2);
    expect(s.nights).toBe(1);
    expect(s.weekendShifts).toBe(1);
    expect(s.holidayShifts).toBe(1);
    expect(s.balance).toBe(32 - 160);
  });
  it('counts missing shifts', () => expect(shiftsMissing(160, 120)).toBe(4));
  it('normalises codes', () => expect(normalizeCode(' bn1 ')).toBe('BN1'));
});

describe('coverage', () => {
  it('flags a night without exactly two on BN', () => {
    const dates = monthDates('2027-01').slice(0, 2);
    const c = coverage(['BN'], dates,
      [{ date: dates[0], code: 'BN1' }, { date: dates[0], code: 'BN2' }, { date: dates[1], code: 'BN1' }],
      DEFAULT_SHIFT_TYPES, DEFAULT_COVERAGE_RULES, h27);
    expect(c.BN[0].ok).toBe(true);
    expect(c.BN[1].ok).toBe(false);
  });
});

import { checkRules } from './rules';
describe('rules', () => {
  it('finds a day shift after a night and double booking', () => {
    const v = checkRules([
      { personId: 'p', date: '2027-01-05', code: 'BN1' }, { personId: 'p', date: '2027-01-06', code: 'BD1' },
      { personId: 'p', date: '2027-01-10', code: 'BD1' }, { personId: 'p', date: '2027-01-10', code: 'PA1D' },
      { personId: 'q', date: '2027-01-05', code: 'BN1' }, { personId: 'q', date: '2027-01-06', code: 'LD' },
    ], DEFAULT_SHIFT_TYPES);
    expect(v.map((x) => x.rule)).toEqual(['rest_after_night', 'double_booking']);
  });
});

describe('edge cases at month and year boundaries', () => {
  const T = DEFAULT_SHIFT_TYPES;
  it('credits a night on the 31st to the month it starts in, and ignores other months', () => {
    const s = personMonthStats({ employmentPct: 100 }, '2027-01', [
      { date: '2026-12-31', code: 'BN1' }, { date: '2027-01-31', code: 'BN1' }, { date: '2027-02-01', code: 'BD1' },
    ], T, h27);
    expect(s.shifts).toBe(1);
    expect(s.nights).toBe(1);
    expect(s.weekendShifts).toBe(1); // 31. 1. 2027 is a Sunday
  });
  it('flags a day shift on 1 January after a night on 31 December', () => {
    const v = checkRules([
      { personId: 'A', date: '2026-12-31', code: 'BN1' }, { personId: 'A', date: '2027-01-01', code: 'BD1' },
    ], T);
    expect(v.map((x) => [x.rule, x.date])).toEqual([['rest_after_night', '2027-01-01']]);
  });
  it('handles a 0 % share, an empty month and unknown codes without NaN', () => {
    const s = personMonthStats({ employmentPct: 0 }, '2027-02', [{ date: '2027-02-03', code: ' bd1 ' }], T, h27);
    expect(s.obligation).toBe(0);
    expect(s.hours).toBe(0);
    expect(s.unknownCodes).toEqual([' bd1 ']);
    expect(Number.isNaN(s.balance)).toBe(false);
    expect(personMonthStats({ employmentPct: 60 }, '2027-02', [], T, h27).balance).toBe(-91.2); // 19 days × 8 h × 60 %
  });
  it('lists 28/29/30/31 days and the Monday-first weekday right across years', () => {
    expect(monthDates('2028-02')).toHaveLength(29);
    expect(monthDates('2027-02')).toHaveLength(28);
    expect(monthDates('2027-12').at(-1)).toBe('2027-12-31');
    expect(weekday('2027-01-01')).toBe(4); // Friday
  });
});

describe('earliestSickDate (W-15)', () => {
  const types = [{ code: 'BN1', isNight: true }, { code: 'BD1', isNight: false }];
  it('allows yesterday after a night shift that started yesterday', async () => {
    const { earliestSickDate } = await import('./sick');
    const a = (code: string, date: string) => ({ personId: 'p1', date, code });
    expect(earliestSickDate('p1', '2027-02-10', [a('BN1', '2027-02-09')], types)).toBe('2027-02-09');
    expect(earliestSickDate('p1', '2027-02-10', [a('BD1', '2027-02-09')], types)).toBe('2027-02-10');
    expect(earliestSickDate('p2', '2027-02-10', [a('BN1', '2027-02-09')], types)).toBe('2027-02-10');
  });
});

describe('checkConsecutive (S-03)', () => {
  it('warns once per run of more than 4 shifts in a row', async () => {
    const { checkConsecutive } = await import('./rules');
    const types = DEFAULT_SHIFT_TYPES;
    const run = (n: number, start = 1) => Array.from({ length: n }, (_, i) => ({ personId: 'p', date: `2027-02-${String(start + i).padStart(2, '0')}`, code: 'BD1' }));
    expect(checkConsecutive(run(4), types)).toHaveLength(0);
    const w = checkConsecutive(run(7), types);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ date: '2027-02-05', run: 7 });
    expect(checkConsecutive([...run(4), ...run(4, 6)], types)).toHaveLength(0);
  });
});
