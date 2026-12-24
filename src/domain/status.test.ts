import { describe, expect, it } from 'vitest';
import { currentStatus } from './status';
import { personalSlips, eurText, taxRowId } from './payroll';
import type { Payslip } from './types';

const types = [{ id: 'BD1', code: 'BD1', kind: 'shift', creditHours: 12 }] as never[];
const holidays: never[] = [];
describe('currentStatus with hours elsewhere', () => {
  const p = { employmentPct: 100, annualLeaveDays: 25 };
  const a = [{ date: '2026-12-01', code: 'BD1' }];
  it('adds hours worked elsewhere to the balance (same as statistics)', () => {
    const base = currentStatus(p, a, types, holidays, '2026-12-10');
    const withAway = currentStatus(p, a, types, holidays, '2026-12-10', (m) => (m === '2026-12' ? 20 : 0));
    expect(withAway.hoursBalance - base.hoursBalance).toBe(20);
    expect(withAway.elsewhere).toBe(20);
  });
});
describe('payslip safety', () => {
  const slip = (o: Partial<Payslip>): Payslip => ({ id: 'x', personId: 'p', month: '2026-11', gross: 1, net: 1, contributions: 0, incomeTax: 0, allowances: 0, travel: 0, meal: 0, oneOff: 0, source: 'manual', createdAt: '', ...o });
  it('eurText never throws', () => {
    expect(eurText(null)).toBe('–'); expect(eurText(NaN)).toBe('–'); expect(eurText('abc')).toBe('–'); expect(eurText(12.5)).toContain('12,50');
  });
  it('personalSlips cleans bad amounts and drops tax rows and invalid months', () => {
    const rows = [slip({ gross: null as unknown as number }), slip({ id: 'y', month: 'abc' as never }), slip({ id: 't', kind: 'tax', month: '2026-00' }), slip({ id: 'o', personId: 'other' })];
    const out = personalSlips(rows, 'p');
    expect(out).toHaveLength(1); expect(out[0].gross).toBe(0);
  });
  it('tax row id', () => expect(taxRowId('p', 2026)).toBe('tax-p-2026'));
});
