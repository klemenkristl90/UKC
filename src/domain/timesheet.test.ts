import { describe, expect, it } from 'vitest';
import { DEFAULT_PAY_RATES, payEstimate, shiftClock, timesheet, timesheetCsv } from './timesheet';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
import { slovenianHolidays } from './holidays';
import type { Assignment, ShiftType } from './types';

const types = DEFAULT_SHIFT_TYPES as ShiftType[];
const hol = slovenianHolidays(2027);
const T = (code: string) => types.find((t) => t.code === code)!;
const A = (date: string, code: string): Assignment => ({ id: `${date}${code}`, versionId: 'v', personId: 'P', date, code, source: 'manual' });
const person = { id: 'P', employmentPct: 100 };

describe('shiftClock', () => {
  it('day shift 07–19 has 12 h and no night hours', () => {
    expect(shiftClock(T('BD1'), '2027-01-13', hol)).toEqual({ hours: 12, night: 0, sunday: 0, holiday: 0 });
  });
  it('night shift 19–07 has 8 night hours (22–06)', () => {
    expect(shiftClock(T('BN1'), '2027-01-13', hol)).toEqual({ hours: 12, night: 8, sunday: 0, holiday: 0 });
  });
  it('Saturday night runs 7 h into Sunday; Sunday day shift is all Sunday', () => {
    expect(shiftClock(T('BN1'), '2027-01-16', hol)!.sunday).toBe(7);
    expect(shiftClock(T('BD1'), '2027-01-17', hol)!.sunday).toBe(12);
  });
  it('holiday hours are counted on the holiday only', () => {
    expect(shiftClock(T('BD1'), '2027-01-01', hol)!.holiday).toBe(12); // novo leto
    expect(shiftClock(T('BN1'), '2026-12-31', slovenianHolidays(2026).concat(hol))!.holiday).toBe(7);
  });
});

describe('timesheet', () => {
  // January 2027: 21 working days minus 1 holiday on a working day (1. 1. is Friday; 2. 1. Saturday) = 20 days = 160 h.
  it('regular hours up to the norm, the rest is overtime', () => {
    const days = ['04', '05', '06', '07', '08', '11', '12', '13', '14', '15', '18', '19', '20', '21'].map((d) => A(`2027-01-${d}`, 'BD1'));
    const t = timesheet(person, '2027-01', days, types, hol);
    expect(t.norm).toBe(160);
    expect(t.worked).toBe(168);
    expect(t.regular).toBe(160);
    expect(t.overtime).toBe(8);
    expect(t.difference).toBe(8);
    expect(t.regular + t.overtime).toBe(t.worked);
  });
  it('absences are credited, corrections are added, half time halves the norm', () => {
    const t = timesheet({ id: 'P', employmentPct: 50 }, '2027-01', [A('2027-01-04', 'BD1'), A('2027-01-05', 'LD'), A('2027-01-06', 'BS'), A('2027-02-01', 'BD1')], types, hol,
      [{ id: 'x', personId: 'P', month: '2027-01', hours: 2.5, note: '', enteredBy: 'A', createdAt: '' }, { id: 'y', personId: 'Q', month: '2027-01', hours: 9, note: '', enteredBy: 'A', createdAt: '' }]);
    expect(t.norm).toBe(80);
    expect(t.worked).toBe(14.5);
    expect(t.absenceHours).toBe(16);
    expect(t.absences.map((a) => a.code)).toEqual(['LD', 'BS']);
    expect(t.credited).toBe(30.5);
    expect(t.overtime).toBe(0);
    expect(t.difference).toBe(-49.5);
  });
  it('night, Sunday, holiday, duty and standby hours', () => {
    const t = timesheet(person, '2027-01', [A('2027-01-01', 'BD1'), A('2027-01-13', 'BN1'), A('2027-01-17', 'BD1'), A('2027-01-20', 'MK'), A('2027-01-21', 'PRI')], types, hol);
    expect(t.holiday).toBe(12);
    expect(t.sunday).toBe(12);
    expect(t.duty).toBe(12);
    expect(t.standby).toBe(12);
    expect(t.night).toBe(8 + 8); // BN1 and the night part of the MK duty
    expect(t.shifts).toBe(4); // standby is not a shift
    expect(t.worked).toBe(48);
  });
});

describe('payEstimate', () => {
  it('adds base, overtime and allowances; the sum of lines is the gross', () => {
    const days = ['04', '05', '06', '07', '08', '11', '12', '13', '14', '15', '18', '19', '20'].map((d) => A(`2027-01-${d}`, 'BD1'));
    const t = timesheet(person, '2027-01', [...days, A('2027-01-21', 'BN1'), A('2027-01-17', 'BD1')], types, hol);
    expect(t.worked).toBe(180);
    const p = payEstimate(t, 'specialist', DEFAULT_PAY_RATES);
    const by = Object.fromEntries(p.lines.map((l) => [l.label.split(' (')[0], l.amount]));
    expect(by['Redno delo']).toBe(160 * 24);
    expect(by['Nadure']).toBe(624);
    expect(by['Dodatek za nočno delo']).toBe(76.8);
    expect(by['Dodatek za nedeljo']).toBe(259.2);
    expect(p.gross).toBe(Math.round(p.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100);
    expect(payEstimate(t, 'specializant', { ...DEFAULT_PAY_RATES, overtimePct: 50 }).lines[1].amount).toBe(450);
  });
  it('CSV has a header, one row per person and decimal commas', () => {
    const t = timesheet(person, '2027-01', [A('2027-01-04', 'BD1')], types, hol, [{ id: 'x', personId: 'P', month: '2027-01', hours: 0.5, note: '', enteredBy: 'A', createdAt: '' }]);
    const csv = timesheetCsv('2027-01', [{ name: 'Specialist 01', category: 'specialist', pct: 100, t, gross: 300 }]);
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"Specialist 01";specialist;100;160;12,5;');
  });
});
