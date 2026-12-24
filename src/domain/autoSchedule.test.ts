import { describe, expect, it } from 'vitest';
import { proposeSchedule } from './autoSchedule';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
import { DEFAULT_COVERAGE_RULES } from './coverage';
import { monthDates } from './dates';
import type { Person } from './types';
import type { DayWish } from './scheduleWishes';

const person = (id: string, o: Partial<Person> = {}): Person => ({ id, firstName: id, lastName: '', displayName: id, email: '', category: 'specialist', employmentPct: 100, units: ['EZB'], independent: true, active: true, ...o });
const people = Array.from({ length: 12 }, (_, i) => person(`P${String(i + 1).padStart(2, '0')}`));
const base = { month: '2027-02', dates: monthDates('2027-02'), people, existing: [], wishes: new Map<string, Map<string, DayWish[]>>(), types: DEFAULT_SHIFT_TYPES, rules: DEFAULT_COVERAGE_RULES, holidays: [], groups: ['BD', 'BN'], unit: 'EZB' };

describe('proposeSchedule', () => {
  it('meets the coverage rules when there are enough people', () => {
    const r = proposeSchedule(base);
    expect(r.gaps).toEqual([]);
    const nightsOn = (d: string) => r.edits.filter((e) => e.colId === d && e.value.startsWith('BN')).length;
    expect(base.dates.every((d) => nightsOn(d) === 2)).toBe(true);
  });
  it('never gives a day shift after a night and respects "cannot" wishes', () => {
    const must: DayWish = { type: 'X', priority: 'must', standing: false };
    const wishes = new Map([['P01', new Map([['2027-02-03', [must]]])]]);
    const r = proposeSchedule({ ...base, wishes });
    expect(r.edits.find((e) => e.rowId === 'P01' && e.colId === '2027-02-03')).toBeUndefined();
    const by = new Map(r.edits.map((e) => [`${e.rowId}|${e.colId}`, e.value]));
    for (const e of r.edits) if (e.value.startsWith('BN')) {
      const [y, m, d] = e.colId.split('-').map(Number);
      const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
      expect(by.get(`${e.rowId}|${next}`)?.startsWith('BD') ?? false).toBe(false);
    }
  });
  it('respects the last night of the previous month: no day shift on the 1st (sim finding)', () => {
    const before = people.slice(0, 6).map((p) => ({ personId: p.id, date: '2027-01-31', code: 'BN1' }));
    const r = proposeSchedule({ ...base, before });
    for (const p of people.slice(0, 6)) expect(r.edits.find((e) => e.rowId === p.id && e.colId === '2027-02-01' && !e.value.startsWith('BN'))).toBeUndefined();
    expect(r.edits.every((e) => e.colId >= '2027-02-01')).toBe(true);
  });
  it('keeps existing entries and reports gaps when people are missing', () => {
    const r = proposeSchedule({ ...base, people: people.slice(0, 3) });
    expect(r.gaps.length).toBeGreaterThan(0);
  });
  it('fills part-timers to the same share of their target as full-timers', () => {
    const mixed = [...Array.from({ length: 22 }, (_, i) => person(`F${String(i + 1).padStart(2, '0')}`)), person('H60', { employmentPct: 60 }), person('H70', { employmentPct: 70 }), person('H80', { employmentPct: 80 })];
    const r = proposeSchedule({ ...base, people: mixed });
    const share = (id: string) => { const l = r.load.find((x) => x.personId === id)!; return l.entries / l.target; };
    const full = mixed.filter((p) => p.employmentPct === 100).map((p) => share(p.id));
    const avg = full.reduce((a, b) => a + b, 0) / full.length;
    for (const id of ['H60', 'H70', 'H80']) expect(Math.abs(share(id) - avg)).toBeLessThan(0.2);
  });
  it('required places are filled before recommended ones, and a gap says which level it is and why', () => {
    // Three people, everybody else away: nights (required, 2) must be covered; days (recommended, 4) get what is left.
    const few = people.slice(0, 5);
    const rules = [{ id: 'n', unit: 'EZB' as const, group: 'BN', dayType: 'all' as const, min: 2, max: 2 }, { id: 'd', unit: 'EZB' as const, group: 'BD', dayType: 'all' as const, min: 4, max: null, level: 'recommended' as const }];
    const r = proposeSchedule({ ...base, people: few, rules });
    expect(r.gaps.filter((g) => g.level === 'required')).toEqual([]);
    expect(r.gaps.some((g) => g.level === 'recommended' && g.group === 'BD')).toBe(true);
    expect(base.dates.every((d) => r.edits.filter((e) => e.colId === d && e.value.startsWith('BN')).length === 2)).toBe(true);
  });
  it('a must wish wins over required coverage: the place stays empty and is reported', () => {
    const away: DayWish = { type: 'LD', priority: 'must', standing: false };
    const wishes = new Map(people.map((p) => [p.id, new Map([['2027-02-10', [away]]])]));
    const r = proposeSchedule({ ...base, wishes });
    expect(r.edits.filter((e) => e.colId === '2027-02-10')).toEqual([]);
    const gap = r.gaps.find((g) => g.date === '2027-02-10' && g.group === 'BN')!;
    expect(gap).toMatchObject({ missing: 2, level: 'required' });
    expect(gap.why).toContain('12 z obvezno željo');
  });
});

describe('proposalDates (S-02)', () => {
  it('drops days before today', async () => {
    const { proposalDates } = await import('./autoSchedule');
    expect(proposalDates(['2026-12-23', '2026-12-24', '2026-12-25'], '2026-12-24')).toEqual(['2026-12-24', '2026-12-25']);
    expect(proposalDates(['2027-01-01'], '2026-12-24')).toEqual(['2027-01-01']);
  });
});
