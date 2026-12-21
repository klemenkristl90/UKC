import { describe, expect, it } from 'vitest';
import { checkSlipAgainstSchedule, contractIncome, estimateTax, parseImport, taxByBrackets, type ScheduleFacts } from './payroll';
import type { Payslip } from './types';

const slip = (o: Partial<Payslip> = {}): Payslip => ({ id: 'p', personId: 'x', month: '2026-03', gross: 5000, net: 3200, contributions: 1100, incomeTax: 700, allowances: 0, travel: 0, meal: 0, oneOff: 0, source: 'manual', createdAt: '', ...o });
const facts: ScheduleFacts = { fond: 168, leaveDays: 4, sickDays: 0, holidayWorkdays: 1, shiftDays: 14, nightShifts: 6, shiftHours: 168 };

describe('payslip vs schedule check', () => {
  it('passes when hours and days match', () => {
    const r = checkSlipAgainstSchedule(slip({ details: { hours: 168, leaveHours: 32, sickHours: 0, holidayHours: 8, nightHours: 48, mealDays: 14, travelDays: 14 } }), facts);
    expect(r.every((x) => x.status === 'ok')).toBe(true);
  });
  it('warns on a mismatch and reports missing values as info', () => {
    const r = checkSlipAgainstSchedule(slip({ details: { hours: 160, leaveHours: 24 } }), facts);
    expect(r.find((x) => x.rule.startsWith('Plačane ure'))?.status).toBe('warn');
    expect(r.find((x) => x.rule.startsWith('Ure dopusta'))?.status).toBe('warn');
    expect(r.find((x) => x.rule.startsWith('Ure bolniške'))?.status).toBe('info');
  });
});

describe('tax estimate', () => {
  it('applies the brackets', () => { expect(taxByBrackets(9721.43)).toBe(1555.43); expect(taxByBrackets(0)).toBe(0); });
  it('contract income: base is gross minus costs and contributions', () => {
    const c = contractIncome(624);
    expect(c.base).toBe(520.26); expect(c.advance).toBe(130.07);
  });
  it('refund when advances exceed the tax', () => {
    const e = estimateTax([slip({ gross: 20000, contributions: 4400, incomeTax: 4000 })], 2026, [], 0, 0);
    expect(e.refund).toBe(e.difference >= 0);
    expect(e.base).toBeGreaterThan(0);
  });
});

describe('import details', () => {
  it('reads optional details', () => {
    const r = parseImport({ month: '2026-03', gross: 1, net: 1, details: { hours: '168', mealDays: 14, bad: 5 } });
    expect(r.ok && r.slip.details).toEqual({ hours: 168, mealDays: 14 });
  });
});
