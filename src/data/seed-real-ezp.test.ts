import { describe, expect, it } from 'vitest';
import { ezpElsewhere } from './seed-real-ezp';
import { buildRealSeed } from './seed-real';
import { elsewhereHours, obligationHours, personMonthStats } from '@/domain/hours';
import { DEFAULT_SHIFT_TYPES } from '@/domain/shiftTypes';
import { slovenianHolidays } from '@/domain/holidays';

const holidays = slovenianHolidays(2027).map((h) => ({ ...h, id: h.date }));

describe('hours elsewhere', () => {
  it('count toward the balance, not toward the scheduled hours', () => {
    const types = DEFAULT_SHIFT_TYPES.map((t) => ({ ...t, id: t.code }));
    const s = personMonthStats({ employmentPct: 100 }, '2027-02', [{ date: '2027-02-01', code: 'BD1' }], types, holidays, elsewhereHours([{ personId: 'a', month: '2027-02', hours: 100 }, { personId: 'a', month: '2027-01', hours: 50 }], 'a', '2027-02'));
    expect([s.hours, s.elsewhere, s.balance]).toEqual([12, 100, 12 + 100 - s.obligation]);
  });
  it('unknown people get nothing from the EzP/MK workbook', () => {
    expect(ezpElsewhere([{ id: 'nobody', employmentPct: 100 }], {}, holidays, () => 0, 'x')).toEqual([]);
  });
  it('real seed: one row per person and month, and never a plus from hours elsewhere alone', () => {
    const s = buildRealSeed();
    expect(s.timeAdjustments.length).toBeGreaterThan(20);
    expect(new Set(s.timeAdjustments.map((a) => a.id)).size).toBe(s.timeAdjustments.length);
    for (const a of s.timeAdjustments) {
      const p = s.persons.find((x) => x.id === a.personId)!;
      const st = personMonthStats(p, a.month, s.assignments.filter((x) => x.personId === p.id && x.versionId === `ver_EZB_${a.month}_1`), s.shiftTypes, s.holidays);
      expect(a.hours).toBeGreaterThan(0);
      expect(st.hours + a.hours).toBeLessThanOrEqual(Math.max(st.hours, obligationHours(a.month, p.employmentPct, s.holidays)) + 0.05);
      expect(a.note).not.toMatch(/@|\d{6,}/);
    }
  });
});
