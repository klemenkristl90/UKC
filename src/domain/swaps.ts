// Swap, takeover and shift-market logic: simulate the change on a list of assignments and check the rules.
// Every change needs the admin's confirmation (nothing is approved automatically); the check only tells the
// admin what to look at. Pure functions only.
import type { Assignment, CoverageRule, Holiday, ISODate, Person, ShiftType, SwapRequest } from './types';
import { coverage } from './coverage';
import { checkRules } from './rules';
import { shiftTypeMap } from './shiftTypes';
import { formatDate } from './dates';

export interface SwapContext {
  /** Assignments of the published schedule (all units). */
  assignments: Assignment[];
  persons: Person[];
  types: ShiftType[];
  rules: CoverageRule[];
  holidays: Holiday[];
  /** Sick reports that still wait for the administrator: their shifts cannot change hands meanwhile. */
  openSick?: { personId: string; from: string; to: string }[];
}

export type SwapOp = Pick<SwapRequest, 'type' | 'requesterId' | 'fromDate' | 'fromCode' | 'counterpartId' | 'toDate' | 'toCode'>;

export interface SwapSimulation {
  ok: boolean;
  error?: string;
  /** Assignments after the change. */
  next: Assignment[];
  removedIds: string[];
  added: Assignment[];
}

export interface SwapViolation {
  rule: 'double_booking' | 'rest_after_night' | 'needs_supervisor' | 'unit';
  personId: string;
  date: ISODate;
  message: string;
}

export interface SwapEvaluation {
  sim: SwapSimulation;
  /** Rule violations the change would introduce (violations that already exist are not counted). */
  violations: SwapViolation[];
  /** Coverage groups and days where the head count changes. */
  coverageChanges: { group: string; date: ISODate; before: number; after: number }[];
  /** Coverage groups and days where the number of independent doctors changes (a decrease needs the admin). */
  compositionChanges: { group: string; date: ISODate; before: number; after: number }[];
  /**
   * clean = no warnings, review = coverage or team composition changes (the admin looks at it),
   * blocked = breaks a hard rule (employees cannot propose it; the admin may still confirm it).
   * The admin confirms every change whatever the value.
   */
  decision: 'clean' | 'review' | 'blocked';
  reasons: string[];
}

const fail = (assignments: Assignment[], error: string): SwapSimulation =>
  ({ ok: false, error, next: assignments, removedIds: [], added: [] });

/**
 * Apply the operation to a copy of the assignments.
 * - swap: requester's shift goes to the counterpart, counterpart's shift goes to the requester.
 * - takeover / market: requester's shift goes to the counterpart.
 * Moved rows get a new id and source 'swap'.
 */
export function simulateSwap(assignments: Assignment[], op: SwapOp): SwapSimulation {
  if (!op.counterpartId) return fail(assignments, 'Ni izbrane osebe, ki izmeno prevzame.');
  if (op.counterpartId === op.requesterId) return fail(assignments, 'Menjava s samim seboj ni mogoča.');
  const mine = assignments.find((a) => a.personId === op.requesterId && a.date === op.fromDate && a.code === op.fromCode);
  if (!mine) return fail(assignments, `Izmene ${op.fromCode} ${formatDate(op.fromDate)} ni več v objavljenem urniku pobudnika.`);
  const moved = (a: Assignment, personId: string): Assignment =>
    ({ ...a, id: `${a.id}~${personId}`, personId, source: 'swap', locked: undefined });
  const removed = [mine];
  const added = [moved(mine, op.counterpartId)];
  if (op.type === 'swap') {
    if (!op.toDate || !op.toCode) return fail(assignments, 'Manjka izmena nasprotne strani.');
    if (op.toDate === op.fromDate && op.toCode === op.fromCode) return fail(assignments, 'Obe osebi imata isto izmeno isti dan: menjava ne spremeni ničesar.');
    const theirs = assignments.find((a) => a.personId === op.counterpartId && a.date === op.toDate && a.code === op.toCode);
    if (!theirs) return fail(assignments, `Izmene ${op.toCode} ${formatDate(op.toDate)} ni več v objavljenem urniku nasprotne strani.`);
    removed.push(theirs);
    added.push(moved(theirs, op.requesterId));
  }
  const removedIds = removed.map((a) => a.id);
  return { ok: true, next: [...assignments.filter((a) => !removedIds.includes(a.id)), ...added], removedIds, added };
}

/** Number of independent doctors per coverage group on one day. */
export function independentCount(assignments: Assignment[], date: ISODate, persons: Person[], types: ShiftType[]): Map<string, { total: number; independent: number; dependent: string[] }> {
  const map = shiftTypeMap(types);
  const byId = new Map(persons.map((p) => [p.id, p]));
  const out = new Map<string, { total: number; independent: number; dependent: string[] }>();
  for (const a of assignments) {
    if (a.date !== date) continue;
    const t = map.get(a.code);
    if (!t || t.kind !== 'shift') continue;
    const g = out.get(t.group) ?? { total: 0, independent: 0, dependent: [] };
    g.total += 1;
    if (byId.get(a.personId)?.independent) g.independent += 1; else g.dependent.push(a.personId);
    out.set(t.group, g);
  }
  return out;
}

/**
 * Hard rules on the given people and days:
 * double booking and rest after a night (checkRules), a shift outside the person's units,
 * and a non-independent doctor left without an independent one in the same coverage group.
 */
export function hardViolations(assignments: Assignment[], personIds: string[], dates: ISODate[], ctx: Omit<SwapContext, 'assignments'>): SwapViolation[] {
  const map = shiftTypeMap(ctx.types);
  const byId = new Map(ctx.persons.map((p) => [p.id, p]));
  const out: SwapViolation[] = checkRules(assignments.filter((a) => personIds.includes(a.personId)), ctx.types);
  for (const a of assignments) {
    if (!personIds.includes(a.personId) || !dates.includes(a.date)) continue;
    const unit = map.get(a.code)?.unit;
    const p = byId.get(a.personId);
    if (unit && p && !p.units.includes(unit)) {
      out.push({ rule: 'unit', personId: a.personId, date: a.date, message: `${p.displayName} ne dela v enoti ${unit} (${a.code})` });
    }
  }
  for (const date of dates) {
    for (const [group, g] of independentCount(assignments, date, ctx.persons, ctx.types)) {
      if (g.total > 0 && g.independent === 0) {
        out.push({ rule: 'needs_supervisor', personId: g.dependent[0], date, message: `${group} ${formatDate(date)}: na izmeni ni samostojnega zdravnika` });
      }
    }
  }
  return out;
}

const key = (v: SwapViolation) => `${v.rule}|${v.rule === 'needs_supervisor' ? v.message : v.personId}|${v.date}`;

/** Check the operation and classify it for the admin: clean, needs a look, or breaking a hard rule. */
export function evaluateSwap(op: SwapOp, ctx: SwapContext): SwapEvaluation {
  const sim = simulateSwap(ctx.assignments, op);
  if (!sim.ok) {
    return { sim, violations: [], coverageChanges: [], compositionChanges: [], decision: 'blocked', reasons: [sim.error ?? 'Menjava ni mogoča.'] };
  }
  const people = [op.requesterId, op.counterpartId!];
  const sick = (personId: string | undefined, date: string | undefined) => !!personId && !!date && (ctx.openSick ?? []).some((r) => r.personId === personId && r.from <= date && r.to >= date);
  const blockedBySick = sick(op.requesterId, op.fromDate) ? op.fromDate : op.type === 'swap' && sick(op.counterpartId ?? undefined, op.toDate ?? undefined) ? op.toDate! : null;
  if (blockedBySick) {
    return { sim, violations: [], coverageChanges: [], compositionChanges: [], decision: 'blocked', reasons: [`za izmeno ${formatDate(blockedBySick)} je prijavljena bolniška, ki še čaka na administratorja`] };
  }
  const dates = [...new Set([op.fromDate, ...(op.type === 'swap' && op.toDate ? [op.toDate] : [])])];
  const before = new Set(hardViolations(ctx.assignments, people, dates, ctx).map(key));
  const violations = hardViolations(sim.next, people, dates, ctx).filter((v) => !before.has(key(v)));

  const groups = [...new Set(ctx.types.filter((t) => t.kind === 'shift').map((t) => t.group))];
  const covBefore = coverage(groups, dates, ctx.assignments, ctx.types, ctx.rules, ctx.holidays);
  const covAfter = coverage(groups, dates, sim.next, ctx.types, ctx.rules, ctx.holidays);
  const coverageChanges: SwapEvaluation['coverageChanges'] = [];
  const compositionChanges: SwapEvaluation['compositionChanges'] = [];
  dates.forEach((date, i) => {
    const indBefore = independentCount(ctx.assignments, date, ctx.persons, ctx.types);
    const indAfter = independentCount(sim.next, date, ctx.persons, ctx.types);
    for (const group of groups) {
      const b = covBefore[group][i].count, a = covAfter[group][i].count;
      if (a !== b) coverageChanges.push({ group, date, before: b, after: a });
      const ib = indBefore.get(group)?.independent ?? 0, ia = indAfter.get(group)?.independent ?? 0;
      if (ia !== ib) compositionChanges.push({ group, date, before: ib, after: ia });
    }
  });

  // A hard violation is the whole answer; composition details only matter when the admin has to look closer.
  const reasons = violations.length ? violations.map((v) => v.message) : [
    ...coverageChanges.map((c) => `Pokritost ${c.group} ${formatDate(c.date)}: ${c.before} → ${c.after}`),
    ...compositionChanges.filter((c) => c.after < c.before).map((c) => `Sestava ${c.group} ${formatDate(c.date)}: samostojnih ${c.before} → ${c.after}`),
  ];
  // More independent doctors on a shift is never worse; only a decrease needs the admin.
  const weaker = compositionChanges.some((c) => c.after < c.before);
  const decision = violations.length ? 'blocked' : coverageChanges.length || weaker ? 'review' : 'clean';
  return { sim, violations, coverageChanges, compositionChanges, decision, reasons };
}

/** A cell picked in the swap grid: a person on a day, with the code when the cell holds a shift. */
export interface GridCell { personId: string; date: ISODate; code?: string }

/**
 * Operation for two picked cells: the first is the shift that changes hands, the second is the other person.
 * A second cell with a shift = 1:1 swap, an empty second cell = the other person takes over the first shift.
 */
export function opFromCells(first: GridCell & { code: string }, second: GridCell): SwapOp {
  return second.code
    ? { type: 'swap', requesterId: first.personId, fromDate: first.date, fromCode: first.code, counterpartId: second.personId, toDate: second.date, toCode: second.code }
    : { type: 'takeover', requesterId: first.personId, fromDate: first.date, fromCode: first.code, counterpartId: second.personId };
}

export interface SwapChangeLine {
  personId: string;
  /** Shift the person gives away (none for the person who only takes over). */
  gives?: { date: ISODate; code: string };
  /** Shift the person gets (none for the person who only gives a shift away). */
  gets?: { date: ISODate; code: string };
}

/** Who gives which shift and who gets which: one line per person, for the preview before a change. */
export function changeLines(op: SwapOp): SwapChangeLine[] {
  if (!op.counterpartId) return [];
  const mine = { date: op.fromDate, code: op.fromCode };
  if (op.type === 'swap' && op.toDate && op.toCode) {
    const theirs = { date: op.toDate, code: op.toCode };
    return [{ personId: op.requesterId, gives: mine, gets: theirs }, { personId: op.counterpartId, gives: theirs, gets: mine }];
  }
  return [{ personId: op.requesterId, gives: mine }, { personId: op.counterpartId, gets: mine }];
}
