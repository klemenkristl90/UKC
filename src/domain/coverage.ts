import type { Assignment, CoverageRule, Holiday, ISODate, ShiftType } from './types';
import { isWeekend } from './dates';
import { isHoliday } from './holidays';
import { shiftTypeMap } from './shiftTypes';

/** Defaults. Only "BN exactly 2" is confirmed by the department; the rest are assumptions. */
export const DEFAULT_COVERAGE_RULES: CoverageRule[] = [
  { id: 'cov-bn', unit: 'EZB', group: 'BN', dayType: 'all', min: 2, max: 2 },
  { id: 'cov-bd', unit: 'EZB', group: 'BD', dayType: 'all', min: 4, max: null, assumption: true },
  { id: 'cov-pa1d', unit: 'EZP', group: 'PA1D', dayType: 'all', min: 1, max: null, assumption: true },
  { id: 'cov-pan', unit: 'EZP', group: 'PAN', dayType: 'all', min: 1, max: null, assumption: true },
];

export interface CoverageCell {
  group: string;
  date: ISODate;
  count: number;
  min: number | null;
  max: number | null;
  ok: boolean;
  /** Level of the rule that applies; a gap of a 'recommended' rule is a warning, not an error. */
  level: 'required' | 'recommended';
}

export function ruleFor(rules: CoverageRule[], group: string, date: ISODate, holidays: Holiday[]): CoverageRule | undefined {
  const special = isWeekend(date) || isHoliday(date, holidays);
  return (
    rules.find((r) => r.group === group && r.dayType === (special ? 'weekend_holiday' : 'weekday')) ??
    rules.find((r) => r.group === group && r.dayType === 'all')
  );
}

/** Count of assignments per coverage group and day, checked against the rules. */
export function coverage(
  groups: string[],
  dates: ISODate[],
  assignments: Pick<Assignment, 'date' | 'code'>[],
  types: ShiftType[],
  rules: CoverageRule[],
  holidays: Holiday[],
): Record<string, CoverageCell[]> {
  const map = shiftTypeMap(types);
  const counts = new Map<string, number>();
  for (const a of assignments) {
    const g = map.get(a.code)?.group;
    if (g) counts.set(`${g}|${a.date}`, (counts.get(`${g}|${a.date}`) ?? 0) + 1);
  }
  const out: Record<string, CoverageCell[]> = {};
  for (const group of groups) {
    out[group] = dates.map((date) => {
      const count = counts.get(`${group}|${date}`) ?? 0;
      const rule = ruleFor(rules, group, date, holidays);
      const ok = !rule || (count >= rule.min && (rule.max === null || count <= rule.max));
      return { group, date, count, min: rule?.min ?? null, max: rule?.max ?? null, ok, level: rule?.level ?? 'required' };
    });
  }
  return out;
}
