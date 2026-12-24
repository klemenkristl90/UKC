import { describe, expect, it } from 'vitest';
import { leaveEntitlement, splitLeaveUse } from './leaveAllowance';
import { leaveBalance } from './stats';
import { currentStatus } from './status';
import { personMonthStats } from './hours';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
import { slovenianHolidays } from './holidays';

const ld = (days: string[]) => days.map((date) => ({ date, code: 'LD' }));
const JAN = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07'];

describe('leave: allocated + carry-over', () => {
  it('without the new fields everything behaves as before', () => {
    expect(leaveEntitlement({}, 2027)).toMatchObject({ allocated: 25, carryOver: 0, available: 25, assumed: true, split: false });
    expect(leaveEntitlement({ annualLeaveDays: 30 }, 2027)).toMatchObject({ allocated: 30, available: 30, assumed: false, split: false });
    expect(leaveBalance({ annualLeaveDays: 30 }, 2027, ld(JAN))).toMatchObject({ quota: 30, used: 4, remaining: 26, carryOver: 0 });
  });
  it('available = allocated + carry-over; the carry-over is used first', () => {
    const p = { annualLeaveDays: 25, leaveAllocated2027: 20, leaveCarryOver2026: 3 };
    expect(leaveEntitlement(p, 2027)).toMatchObject({ allocated: 20, carryOver: 3, available: 23, split: true });
    const b = leaveBalance(p, 2027, ld(JAN));
    expect(b).toMatchObject({ available: 23, used: 4, remaining: 19, remainingCarry: 0, remainingAllocated: 19 });
    expect(leaveBalance(p, 2027, ld(JAN.slice(0, 2)))).toMatchObject({ remainingCarry: 1, remainingAllocated: 20 });
  });
  it('the new fields apply to 2027 only; another year keeps annualLeaveDays', () => {
    expect(leaveEntitlement({ annualLeaveDays: 25, leaveAllocated2027: 20, leaveCarryOver2026: 3 }, 2028)).toMatchObject({ available: 25, split: false });
  });
  it('only one of the fields: the other falls back (allocated = annual quota, carry-over = 0)', () => {
    expect(leaveEntitlement({ annualLeaveDays: 24, leaveCarryOver2026: 2 }, 2027)).toMatchObject({ allocated: 24, carryOver: 2, available: 26 });
    expect(leaveEntitlement({ leaveAllocated2027: 18 }, 2027)).toMatchObject({ allocated: 18, carryOver: 0, available: 18 });
  });
  it('splitLeaveUse never goes below zero for the carry-over', () => {
    expect(splitLeaveUse({ allocated: 10, carryOver: 5 }, JAN)).toMatchObject({ usedFromCarry: 4, remainingCarry: 1, remainingAllocated: 10 });
    expect(splitLeaveUse({ allocated: 10, carryOver: 2 }, JAN)).toMatchObject({ usedFromCarry: 2, usedFromAllocated: 2, remainingAllocated: 8 });
  });
  it('currentStatus uses the new fields, and the old opening balance when they are missing', () => {
    const asg = ld(JAN);
    const t = DEFAULT_SHIFT_TYPES;
    const a = currentStatus({ employmentPct: 100, leaveAllocated2027: 20, leaveCarryOver2026: 3 }, asg, t, [], '2027-01-31');
    expect(a.leave).toMatchObject({ start: 23, used: 4, remaining: 19, remainingCarry: 0, remainingAllocated: 19, split: true });
    const b = currentStatus({ employmentPct: 100, openingBalance: { month: '2027-01', leaveDays: 12, hours: 0 } }, asg, t, [], '2027-01-31');
    expect(b.leave).toMatchObject({ start: 12, used: 4, remaining: 8, split: false });
  });
});

describe('absence credit is always 8 h (decision 24. 12. 2026)', () => {
  it('a part-time person gets 8 h per leave day, not 8 × share', () => {
    const hol = slovenianHolidays(2027);
    const asg = [{ date: '2027-01-04', code: 'LD' }, { date: '2027-01-05', code: 'LD' }, { date: '2027-01-06', code: 'BS' }];
    const full = personMonthStats({ employmentPct: 100 } as any, '2027-01', asg as any, DEFAULT_SHIFT_TYPES, hol);
    const half = personMonthStats({ employmentPct: 50 } as any, '2027-01', asg as any, DEFAULT_SHIFT_TYPES, hol);
    expect(full.hours).toBe(24);
    expect(half.hours).toBe(24);
  });
});
