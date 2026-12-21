// Schedule versions, boards (which units share one grid) and version diff. Pure functions.
import type { Assignment, Person, ScheduleVersion, UnitId, UserAccount, YearMonth } from './types';
import { isRostered } from './persons';

export type BoardId = 'EZB' | 'EZP' | 'PRIP';

/** One schedule grid. `unit` is the value stored in ScheduleVersion.unit; `units` are the units it covers. */
export interface Board {
  id: BoardId;
  unit: UnitId;
  units: UnitId[];
  label: string;
  layout: 'people' | 'posts';
  /** Coverage groups checked against the rules in the control rows. */
  coverageGroups: string[];
  /** Groups another unit is responsible for: counted in the control rows, never flagged. */
  infoGroups: string[];
}

export const BOARDS: Board[] = [
  { id: 'EZB', unit: 'EZB', units: ['EZB', 'POD'], label: 'EzB in POD (urnik UC)', layout: 'people', coverageGroups: ['BD', 'BN', 'POD'], infoGroups: ['PA1D', 'PA2D', 'PAN'] },
  { id: 'EZP', unit: 'EZP', units: ['EZP', 'MK'], label: 'EzP in MK', layout: 'people', coverageGroups: ['PA1D', 'PA2D', 'PAN', 'MK'], infoGroups: ['POD'] },
  { id: 'PRIP', unit: 'PRIP', units: ['PRIP'], label: 'Pripravniki', layout: 'posts', coverageGroups: [], infoGroups: [] },
];

export function boardOf(unit: UnitId): Board {
  return BOARDS.find((b) => b.units.includes(unit)) ?? BOARDS[0];
}

/**
 * The version employees and exports read: status 'published' with the highest number
 * for the month and unit. Undefined when nothing is published yet.
 */
export function latestPublished(versions: ScheduleVersion[], month: YearMonth, unit: UnitId): ScheduleVersion | undefined {
  let best: ScheduleVersion | undefined;
  for (const v of versions) {
    if (v.month !== month || v.unit !== unit || v.status !== 'published') continue;
    if (!best || v.number > best.number) best = v;
  }
  return best;
}

/** Highest number for the month and unit, any status (the one the editor works on). */
export function latestVersion(versions: ScheduleVersion[], month: YearMonth, unit: UnitId): ScheduleVersion | undefined {
  let best: ScheduleVersion | undefined;
  for (const v of versions) {
    if (v.month !== month || v.unit !== unit) continue;
    if (!best || v.number > best.number) best = v;
  }
  return best;
}

export function nextVersionNumber(versions: ScheduleVersion[], month: YearMonth, unit: UnitId): number {
  return (latestVersion(versions, month, unit)?.number ?? 0) + 1;
}

/** Superadmin edits everything; unit_editor edits boards that contain one of their units. */
export function canEditBoard(account: Pick<UserAccount, 'roles' | 'editorOf'> | null, board: Board): boolean {
  if (!account) return false;
  if (account.roles.includes('superadmin')) return true;
  return account.roles.includes('unit_editor') && account.editorOf.some((u) => board.units.includes(u));
}

/**
 * Rows of a board: people whose first (home) unit belongs to the board, plus anyone who already
 * has an entry in the version or was added by hand. Assumption: Person.units[0] is the home unit.
 */
export function boardPersons(persons: Person[], board: Board, assignedIds: Iterable<string>, extraIds: Iterable<string> = []): Person[] {
  const include = new Set<string>([...assignedIds, ...extraIds]);
  return persons.filter((p) => include.has(p.id) || (isRostered(p) && p.units.length > 0 && board.units.includes(p.units[0])));
}

export interface CellDiff {
  /** people layout: personId; posts layout: date. */
  rowId: string;
  /** people layout: date; posts layout: post id. */
  colId: string;
  date: string;
  /** people layout: shift code; posts layout: personId. */
  before: string | null;
  after: string | null;
}

type DiffRow = Pick<Assignment, 'personId' | 'date' | 'code' | 'post'>;

function cellIndex(list: DiffRow[], layout: 'people' | 'posts'): Map<string, { rowId: string; colId: string; date: string; value: string }> {
  const m = new Map<string, { rowId: string; colId: string; date: string; value: string }>();
  for (const a of list) {
    if (layout === 'posts') {
      if (!a.post) continue;
      m.set(`${a.date}|${a.post}`, { rowId: a.date, colId: a.post, date: a.date, value: a.personId });
    } else {
      m.set(`${a.personId}|${a.date}`, { rowId: a.personId, colId: a.date, date: a.date, value: a.code });
    }
  }
  return m;
}

/** Cells that differ between two versions (a = older, b = newer), sorted by date. */
export function diffAssignments(a: DiffRow[], b: DiffRow[], layout: 'people' | 'posts'): CellDiff[] {
  const ia = cellIndex(a, layout), ib = cellIndex(b, layout);
  const out: CellDiff[] = [];
  for (const [k, ca] of ia) {
    const cb = ib.get(k);
    if (!cb) out.push({ rowId: ca.rowId, colId: ca.colId, date: ca.date, before: ca.value, after: null });
    else if (cb.value !== ca.value) out.push({ rowId: ca.rowId, colId: ca.colId, date: ca.date, before: ca.value, after: cb.value });
  }
  for (const [k, cb] of ib) {
    if (!ia.has(k)) out.push({ rowId: cb.rowId, colId: cb.colId, date: cb.date, before: null, after: cb.value });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || x.rowId.localeCompare(y.rowId) || x.colId.localeCompare(y.colId));
}

/** People touched by a diff (both the old and the new person of a post cell). */
export function diffPersons(diff: CellDiff[], layout: 'people' | 'posts'): Set<string> {
  const s = new Set<string>();
  for (const d of diff) {
    if (layout === 'people') s.add(d.rowId);
    else { if (d.before) s.add(d.before); if (d.after) s.add(d.after); }
  }
  return s;
}
