import { describe, expect, it } from 'vitest';
import { leaveBlock, leaveBlockAuto, splitLeaveDays } from './leaveDays';
import { slovenianHolidays } from './holidays';

const hol = slovenianHolidays(2027);
describe('leave days', () => {
  it('blocks weekend and holiday, allows a working day', () => {
    expect(leaveBlock('2027-01-02', hol)).toBe('weekend'); // Saturday
    expect(leaveBlock('2027-01-03', hol)).toBe('weekend');
    expect(leaveBlock('2027-01-01', hol)).toBe('holiday'); // Friday, New Year
    expect(leaveBlock('2027-01-04', hol)).toBeNull();
    expect(leaveBlockAuto('2027-12-25')).toBe('weekend');
    expect(leaveBlockAuto('2027-05-03')).toBeNull();
  });
  it('a range skips weekend and holidays without rejecting the rest', () => {
    const r = splitLeaveDays(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'], hol);
    expect(r.allowed).toEqual(['2027-01-04']);
    expect(r.skipped.map((s) => s.reason)).toEqual(['holiday', 'weekend', 'weekend']);
  });
});
