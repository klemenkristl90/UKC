// The module's demo seed must stay anonymised and show the cases the demo relies on.
import { describe, expect, it } from 'vitest';
import raw from '@/data/seed-uc-2027-01.json';
import { scheduleSeed, EZB_FEB_VERSION, EZP_JAN_VERSION, PRIP_JAN_VERSION } from './seedData';
import { checkRules } from '@/domain/rules';
import { coverage, DEFAULT_COVERAGE_RULES } from '@/domain/coverage';
import { crossUnitConflicts } from '@/domain/scheduleConflicts';
import { DEFAULT_SHIFT_TYPES, normalizeCode } from '@/domain/shiftTypes';
import { slovenianHolidays } from '@/domain/holidays';
import { monthDates } from '@/domain/dates';

const s = scheduleSeed();
const types = [...DEFAULT_SHIFT_TYPES, ...s.shiftTypes!];
const of = (v: string) => s.assignments!.filter((a) => a.versionId === v);

describe('schedule demo seed', () => {
  it('is anonymised and deterministic', () => {
    for (const p of s.persons!) {
      expect(p.email.endsWith('@demo.invalid')).toBe(true);
      expect(p.displayName).toMatch(/^(Kirurg|Specializant kirurgije|Krožeči|Pripravnik|Koordinator pripravnikov) \d\d$/);
    }
    expect(new Set(s.assignments!.map((a) => a.id)).size).toBe(s.assignments!.length);
    expect(s.wishes!.every((w) => w.id.startsWith('sch_'))).toBe(true);
  });
  it('uses only known codes and posts', () => {
    const codes = new Set(types.map((t) => t.code));
    const posts = new Set(s.posts!.map((p) => p.id));
    for (const a of s.assignments!) {
      expect(codes.has(a.code), a.code).toBe(true);
      if (a.versionId === PRIP_JAN_VERSION) expect(posts.has(a.post!)).toBe(true);
    }
  });
  it('EzP January conflicts with the UC schedule for two specialists', () => {
    const uc = (raw as unknown as { osebe: { id: string; izmene: Record<string, string> }[] }).osebe.flatMap((o) =>
      Object.entries(o.izmene).map(([d, c]) => ({ unit: 'EZB', personId: o.id, date: `2027-01-${d.padStart(2, '0')}`, code: normalizeCode(c) })));
    const c = crossUnitConflicts([...uc, ...of(EZP_JAN_VERSION).map((a) => ({ ...a, unit: 'EZP' }))], types);
    expect(c.map((x) => `${x.personId} ${x.date} ${x.kind}`)).toEqual(['SPEC02 2027-01-10 day_after_night', 'SPEC03 2027-01-12 same_day']);
    expect(checkRules(of(EZP_JAN_VERSION), types)).toEqual([]);
  });
  it('pripravniki January has no double booking and no shift after a night', () => {
    expect(of(PRIP_JAN_VERSION).length).toBeGreaterThan(300);
    expect(checkRules(of(PRIP_JAN_VERSION), types)).toEqual([]);
  });
  it('EzB February draft has the planted violations', () => {
    const feb = of(EZB_FEB_VERSION);
    const rules = checkRules(feb, types);
    expect(rules.map((r) => `${r.rule} ${r.date}`)).toEqual(['rest_after_night 2027-02-15']);
    const cov = coverage(['BN'], monthDates('2027-02'), feb, types, DEFAULT_COVERAGE_RULES, slovenianHolidays(2027));
    expect(cov.BN.slice(0, 22).filter((c) => !c.ok).map((c) => c.date)).toEqual(['2027-02-11']);
    expect(feb.filter((a) => a.locked)).toHaveLength(2);
    expect(feb.find((a) => a.personId === 'SPEC07' && a.date === '2027-02-05')?.code).toBe('BD3');
  });
});
