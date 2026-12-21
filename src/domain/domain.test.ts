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
  it('credits 12 h per shift and per absence day', () => {
    const s = personMonthStats({ employmentPct: 100 }, '2027-01',
      [{ date: '2027-01-02', code: 'BN1' }, { date: '2027-01-04', code: 'LD' }, { date: '2027-01-05', code: 'BD1' }],
      DEFAULT_SHIFT_TYPES, h27);
    expect(s.hours).toBe(36);
    expect(s.shifts).toBe(2);
    expect(s.nights).toBe(1);
    expect(s.weekendShifts).toBe(1);
    expect(s.holidayShifts).toBe(1);
    expect(s.balance).toBe(36 - 160);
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
