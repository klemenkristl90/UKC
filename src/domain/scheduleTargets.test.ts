import { describe, expect, it } from 'vitest';
import { scheduleTargets } from './scheduleTargets';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
import { slovenianHolidays } from './holidays';
import type { Person, ShiftType } from './types';

const types = DEFAULT_SHIFT_TYPES.map((t) => ({ ...t, id: t.code })) as ShiftType[];
const holidays = slovenianHolidays(2027).map((h) => ({ ...h, id: h.date }));
const person = (id: string, pct = 100): Person => ({ id, firstName: id, lastName: '', displayName: id, email: `${id}@demo.invalid`, category: 'specialist', employmentPct: pct, units: ['EZB'], independent: true, active: true });
const shifts = (personId: string, month: string, n: number) => Array.from({ length: n }, (_, i) => ({ personId, date: `${month}-${String(i * 2 + 1).padStart(2, '0')}`, code: 'BD1' }));

describe('scheduleTargets', () => {
  // February 2027: 19 working days = 152 h for full time.
  it('fills a person of this board up to a balance of 0, by the share of employment', () => {
    const t = scheduleTargets({ month: '2027-02', people: [person('a'), person('b', 60)], history: [...shifts('a', '2027-01', 14), ...shifts('b', '2027-01', 8)], existing: [], types, holidays });
    expect(t).toEqual([{ personId: 'a', entries: 13, basis: 'balance' }, { personId: 'b', entries: 8, basis: 'balance' }]);
  });
  it('leave already entered lowers the number of shifts still needed', () => {
    const leave = [15, 16, 17, 18, 19].map((d) => ({ personId: 'a', date: `2027-02-${d}`, code: 'LD' }));
    const [t] = scheduleTargets({ month: '2027-02', people: [person('a')], history: shifts('a', '2027-01', 14), existing: leave, types, holidays });
    expect(t.entries - leave.length).toBe(Math.round((152 - 5 * 8) / 12));
  });
  it('somebody who mostly works elsewhere keeps the usual number of shifts instead of the full obligation', () => {
    const [t] = scheduleTargets({ month: '2027-02', people: [person('c')], history: [...shifts('c', '2027-01', 4), ...shifts('c', '2026-12', 6)], existing: [], types, holidays });
    expect(t).toEqual({ personId: 'c', entries: 5, basis: 'history' });
  });
  it('a newcomer without history is treated as a person of this board', () => {
    expect(scheduleTargets({ month: '2027-02', people: [person('n')], history: [], existing: [], types, holidays })[0].basis).toBe('balance');
  });
  it('hours elsewhere entered for the month make the target exact: balance 0 with those hours counted', () => {
    const [t] = scheduleTargets({ month: '2027-02', people: [person('c')], history: [...shifts('c', '2027-01', 4), ...shifts('c', '2026-12', 6)], existing: [], types, holidays,
      elsewhere: [{ personId: 'c', month: '2027-02', hours: 80 }] });
    expect(t).toEqual({ personId: 'c', entries: 6, basis: 'balance' });
  });
  it('hours elsewhere known only for past months do not change the aim: the person is likely still away', () => {
    const [t] = scheduleTargets({ month: '2027-02', people: [person('c')], history: shifts('c', '2027-01', 4), existing: [], types, holidays,
      elsewhere: [{ personId: 'c', month: '2027-01', hours: 112 }] });
    expect(t).toEqual({ personId: 'c', entries: 4, basis: 'history' });
  });
});
