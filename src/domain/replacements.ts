// Who can replace a doctor who dropped out of a shift (sick leave, approved absence). Pure functions only.
import type { Assignment, Holiday, ISODate, Person, ShiftType, Wish } from './types';
import { addDays } from './dates';
import { personMonthStats } from './hours';
import { shiftTypeMap } from './shiftTypes';
import { isRostered } from './persons';

export interface ReplacementRequest {
  date: ISODate;
  code: string;
  /** Person who dropped out (never a candidate). */
  absentPersonId: string;
}

export interface ReplacementCandidate {
  personId: string;
  eligible: boolean;
  /** Why the person cannot take the shift (empty when eligible). */
  blockers: string[];
  sameCategory: boolean;
  independent: boolean;
  /** Has any shift in the month of the dropped shift. People with none probably do not work here this month (rotation elsewhere, away): ranked after those who do. */
  worksThisMonth: boolean;
  /** Hour balance of the month before taking the shift. */
  balance: number;
}

/**
 * Candidates ranked by suitability:
 * 1. eligible first: free that day, not the day after a night (for a day shift), no day shift the next day
 *    (for a night shift), works in the unit of the shift, and independent when nobody independent remains on the shift;
 * 2. same category as the absent doctor;
 * 3. lowest hour balance of the month first.
 * `assignments` is the published schedule after the absent person's shift was removed.
 */
export function rankReplacements(
  req: ReplacementRequest,
  persons: Person[],
  assignments: Assignment[],
  types: ShiftType[],
  holidays: Holiday[],
  /** Submitted wishes: a binding "cannot" / absence / "no day" / "no night" wish on the day makes the person ineligible. */
  wishes: Pick<Wish, 'personId' | 'date' | 'type' | 'priority'>[] = [],
): ReplacementCandidate[] {
  const map = shiftTypeMap(types);
  const target = map.get(req.code);
  const absent = persons.find((p) => p.id === req.absentPersonId);
  const month = req.date.slice(0, 7);
  const prev = addDays(req.date, -1), next = addDays(req.date, 1);
  const byPerson = new Map<string, Assignment[]>();
  for (const a of assignments) byPerson.set(a.personId, [...(byPerson.get(a.personId) ?? []), a]);
  const byId = new Map(persons.map((p) => [p.id, p]));
  // Is an independent doctor still on the same coverage group that day?
  const supervised = assignments.some((a) =>
    a.date === req.date && a.personId !== req.absentPersonId &&
    map.get(a.code)?.kind === 'shift' && map.get(a.code)?.group === target?.group && byId.get(a.personId)?.independent);

  const out = persons.filter((p) => isRostered(p) && p.id !== req.absentPersonId).map((p): ReplacementCandidate => {
    const mine = byPerson.get(p.id) ?? [];
    const blockers: string[] = [];
    for (const a of mine.filter((x) => x.date === req.date)) {
      const t = map.get(a.code);
      blockers.push(t?.kind === 'absence' ? `odsoten (${a.code})` : `ta dan že dela (${a.code})`);
    }
    if (target && !target.isNight) {
      const night = mine.find((a) => a.date === prev && map.get(a.code)?.isNight);
      if (night) blockers.push(`dan po nočni (${night.code})`);
    }
    if (target?.isNight) {
      const day = mine.find((a) => { const t = map.get(a.code); return a.date === next && t?.kind === 'shift' && !t.isNight; });
      if (day) blockers.push(`naslednji dan ima dnevno (${day.code})`);
    }
    for (const w of wishes) {
      if (w.personId !== p.id || w.date !== req.date) continue;
      const away = ['X', 'LD', 'SI', 'BS', 'KU'].includes(w.type);
      if (w.priority === 'must' && (away || (w.type === 'XD' && !target?.isNight) || (w.type === 'XN' && target?.isNight))) blockers.push(`ima željo: ${w.type}`);
    }
    if (target?.unit && !p.units.includes(target.unit)) blockers.push(`ne dela v enoti ${target.unit}`);
    if (!p.independent && !supervised) blockers.push('nesamostojen, na izmeni ne bi bilo samostojnega zdravnika');
    return {
      personId: p.id, eligible: blockers.length === 0, blockers,
      sameCategory: !!absent && p.category === absent.category, independent: p.independent,
      worksThisMonth: mine.some((a) => a.date.startsWith(month) && map.get(a.code)?.kind === 'shift'),
      balance: personMonthStats(p, month, mine, types, holidays).balance,
    };
  });
  return out.sort((a, b) =>
    Number(b.eligible) - Number(a.eligible) ||
    Number(b.worksThisMonth) - Number(a.worksThisMonth) ||
    Number(b.sameCategory) - Number(a.sameCategory) ||
    a.balance - b.balance ||
    a.personId.localeCompare(b.personId));
}
