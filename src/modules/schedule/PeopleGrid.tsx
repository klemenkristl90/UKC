// Editor grid for units with people in rows and days in columns (EzB/POD, EzP/MK).
import { useWishRows } from '@/modules/wishes/validWishes';
import { Avatar } from '@/ui/Avatar';
import { useSession } from '@/auth/session';
import { canSeeBalance } from '@/domain/permissions';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTable } from '@/data/db';
import { coverage } from '@/domain/coverage';
import { dayOf, formatDate, isWeekend, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import { elsewhereHours, personMonthStats } from '@/domain/hours';
import { checkConsecutive, checkRules } from '@/domain/rules';
import type { Board } from '@/domain/schedule';
import { crossUnitConflicts, uniqueAssignments, type UnitAssignment } from '@/domain/scheduleConflicts';
import { describeWish, wishesForPerson, wishTone, wishViolation, type DayWish } from '@/domain/scheduleWishes';
import { normalizeCode, shiftTypeMap } from '@/domain/shiftTypes';
import type { Assignment, Holiday, Person, ShiftType } from '@/domain/types';
import type { CellEdit } from './editor';
import { cellClass, ProblemList, useStableMap, type Problem } from './shared';
import { bounds, useGridSelection } from './useGridSelection';

const GROUPS: [string, Person['category'][]][] = [
  ['Specialisti', ['specialist']],
  ['Specializanti', ['specializant']],
  ['Gostujoči in krožeči', ['rotating_specializant', 'sekundarij', 'guest']],
  ['Pripravniki', ['pripravnik']],
];
const GRID_ID = 'schp';
const MARK: Record<string, string> = { X: 'X', XD: 'XD', XN: 'XN', F: 'F', LD: 'LD', SI: 'SI', BS: 'BS', EXT: 'EXT', WD: '+D', WN: '+N', MENTOR: 'M' };
/** Short text for an empty cell with wishes, so leave, sick leave and "cannot" read without colour. */
const wishMark = (list: DayWish[]) => [...new Set(list.map((w) => MARK[w.type] ?? w.type))].slice(0, 2).join(' ');
// The last four stay in view while the days scroll (see .sum.pin in styles.css).
const SUMS = ['Nočne', 'Vikendi', 'Prazniki', 'Izmene', 'Ure', 'Obveza', 'Saldo'];
const PINNED = 4;

interface DayInfo { date: string; we: boolean; hol: string | null }
type Cells = (Assignment | undefined)[];

interface RowProps {
  r: number;
  person: Person;
  cells: Cells;
  days: DayInfo[];
  month: string;
  tmap: Map<string, ShiftType>;
  types: ShiftType[];
  holidays: Holiday[];
  wishes: Map<string, DayWish[]> | undefined;
  flags: Map<string, string[]> | undefined;
  openSwapDates?: Set<string>;
  names?: Map<string, string>;
  selFrom: number;
  selTo: number;
  act: number;
  buf: string | null;
  hints: string[] | null;
  onName: (id: string) => void;
  /** Hours, obligation and balance of this row visible (owner or superadmin). */
  seeBalance: boolean;
  /** Whole-month cells for the sums (the grid may show only one week). */
  statCells: Cells;
  /** Hours worked elsewhere this month ("ure drugje"). */
  elsewhere: number;
  editable: boolean;
  dnd: { start: (r: number, c: number) => void; drop: (r: number, c: number, copy: boolean) => void };
  onClearRow: (id: string) => void;
}

const Row = memo(function Row(p: RowProps) {
  const stats = useMemo(
    () => personMonthStats(p.person, p.month, p.statCells.filter((a): a is Assignment => !!a), p.types, p.holidays, p.elsewhere),
    [p.person, p.month, p.statCells, p.types, p.holidays, p.elsewhere],
  );
  return (
    <tr role="row">
      <th className="name" role="rowheader" scope="row">
        <button type="button" className="sch-name" onClick={() => p.onName(p.person.id)} title="Odpri želje, saldo in opombe osebe">
          <Avatar person={p.person} size={20} /> {p.person.displayName}
        </button>
        {p.person.employmentPct !== 100 && <span className="note"> {p.person.employmentPct} %</span>}
        {p.editable && p.statCells.some(Boolean) && <button type="button" className="sch-rowclear" onClick={() => p.onClearRow(p.person.id)} title="Izprazni vso vrstico te osebe (razveljavljivo)" aria-label={`Izprazni vrstico: ${p.person.displayName}`}>✕</button>}
      </th>
      {p.days.map((d, c) => {
        const a = p.cells[c];
        const t = a ? p.tmap.get(a.code) : undefined;
        const wl = p.wishes?.get(d.date);
        const tone = wishTone(wl);
        const viol = a ? wishViolation(wl, t) : null;
        const flags = p.flags?.get(d.date);
        const selected = c >= p.selFrom && c <= p.selTo;
        const active = c === p.act;
        let cls = a ? cellClass(t) || 'sch-c-unknown' : d.we || d.hol ? 'we' : '';
        if (tone) cls += a ? ` sch-ws sch-ws-${tone}` : ` sch-w-${tone}`;
        if (viol) cls += viol.hard ? ' sch-viol' : ' sch-viol soft';
        if (a && (viol || a.wishOverride)) cls += ' sch-over';
        if (flags) cls += ' sch-bad';
        const swapOpen = p.openSwapDates?.has(d.date);
        if (swapOpen) cls += ' sch-swapopen';
        if (a?.locked) cls += ' sch-lock';
        if (selected) cls += ' sch-sel';
        if (active) cls += ' sch-act';
        const tip: string[] = [];
        if (a) tip.push(`${a.code}${t ? `: ${t.name}` : ' (neznana koda)'}`);
        if (a?.locked) tip.push('Zaklenjeno');
        if (wl) tip.push(...wl.map((w) => `Želja: ${describeWish(w)}`));
        if (viol) tip.push(`Mimo želje: ${viol.message}`);
        if (a?.wishOverride) tip.push(`Mimo želje potrdil(a) ${p.names?.get(a.wishOverride.by) ?? a.wishOverride.by}, ${formatDate(a.wishOverride.at.slice(0, 10))}`);
        if (flags) tip.push(...flags);
        if (swapOpen) tip.push('Odprta menjava');
        return (
          <td key={d.date} id={`${GRID_ID}-${p.r}-${c}`} role="gridcell" data-r={p.r} data-c={c} className={cls}
            aria-selected={selected || undefined} title={tip.length ? tip.join('\n') : undefined}
            draggable={p.editable && !!a && !a.locked && !(active && p.buf !== null)} onDragStart={(e) => { e.dataTransfer.setData('text/plain', `${p.r},${c}`); e.dataTransfer.effectAllowed = 'copyMove'; p.dnd.start(p.r, c); }}
            onDragOver={p.editable ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? 'copy' : 'move'; } : undefined}
            onDrop={p.editable ? (e) => { e.preventDefault(); p.dnd.drop(p.r, c, e.ctrlKey || e.altKey || e.metaKey); } : undefined}>
            {active && p.buf !== null ? (
              <>
                <span className="sch-buf">{p.buf}</span>
                {p.hints && p.hints.length > 0 && (
                  <span className="sch-hints" aria-hidden="true">{p.hints.map((h, i) => <span key={h} className={i === 0 ? 'first' : ''}>{h}</span>)}</span>
                )}
              </>
            ) : a?.code ?? (wl && wl.length ? <span className="sch-wl" aria-hidden="true">{wishMark(wl)}</span> : '')}
          </td>
        );
      })}
      <td className="sum">{stats.nights}</td>
      <td className="sum">{stats.weekendShifts}</td>
      <td className="sum">{stats.holidayShifts}</td>
      <td className="sum pin p3">{stats.shifts}</td>
      <td className="sum pin p2">{p.seeBalance ? stats.hours : '–'}</td>
      <td className="sum pin p1">{p.seeBalance ? stats.obligation : '–'}</td>
      <td title={p.seeBalance && stats.elsewhere ? `Vključno z ${stats.elsewhere} h drugje (kroženje)` : undefined} className={`sum pin p0 ${p.seeBalance && stats.balance < 0 ? 'neg' : p.seeBalance && stats.balance > 0 ? 'pos' : ''}`}>{p.seeBalance ? `${stats.balance > 0 ? '+' : ''}${stats.balance}${stats.elsewhere ? '*' : ''}` : '–'}</td>
    </tr>
  );
});

export interface PeopleGridProps {
  board: Board;
  month: string;
  dates: string[];
  persons: Person[];
  assignments: Assignment[];
  /** Entries of the other units for the same month (and neighbouring days) for conflicts and shared coverage. */
  others: UnitAssignment[];
  editable: boolean;
  showWishes: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onEdit: (edits: CellEdit[]) => void;
  onLock: (cells: { rowId: string; colId: string }[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  onPerson: (id: string) => void;
  notify: (message: string, tone?: 'err' | 'info') => void;
  focus: { rowId: string; colId: string; n: number } | null;
  /** All dates of the month for the sums when `dates` is only one week. */
  monthDates?: string[];
}

export function PeopleGrid(props: PeopleGridProps) {
  const { board, month, dates, assignments, others, editable } = props;
  const { person: me, isAdmin } = useSession();
  const types = useTable('shiftTypes');
  const rules = useTable('coverageRules');
  const holidays = useTable('holidays');
  const adjustments = useTable('timeAdjustments');
  const allWishes = useWishRows();
  const standing = useTable('standingWishes');
  const [moreCodes, setMoreCodes] = useState(false);

  const tmap = useMemo(() => shiftTypeMap(types), [types]);
  const days = useMemo<DayInfo[]>(() => {
    const h = new Map(holidays.map((x) => [x.date, x.name]));
    return dates.map((date) => ({ date, we: isWeekend(date), hol: h.get(date) ?? null }));
  }, [dates, holidays]);
  const colOf = useMemo(() => new Map(dates.map((d, i) => [d, i])), [dates]);

  const sections = useMemo(() => {
    const out: { label: string; rows: Person[] }[] = [];
    for (const [label, cats] of GROUPS) {
      const rows = props.persons.filter((p) => cats.includes(p.category));
      if (rows.length) out.push({ label, rows });
    }
    return out;
  }, [props.persons]);
  const rows = useMemo(() => sections.flatMap((s) => s.rows), [sections]);
  const rowOf = useMemo(() => new Map(rows.map((p, i) => [p.id, i])), [rows]);

  const cellsByPerson = useStableMap(useMemo(() => {
    const m = new Map<string, Cells>(rows.map((p) => [p.id, new Array<Assignment | undefined>(dates.length).fill(undefined)]));
    for (const a of assignments) {
      const c = colOf.get(a.date);
      const row = m.get(a.personId);
      if (row && c !== undefined) row[c] = a;
    }
    return m;
  }, [rows, assignments, dates, colOf]), (cells) => cells.map((a) => (a ? `${a.code}${a.locked ? '!' : ''}` : '')).join(','));

  const statDates = props.monthDates ?? dates;
  const statCellsByPerson = useStableMap(useMemo(() => {
    const idx = new Map(statDates.map((d, i) => [d, i]));
    const m = new Map<string, Cells>(rows.map((p) => [p.id, new Array<Assignment | undefined>(statDates.length).fill(undefined)]));
    for (const a of assignments) {
      const c = idx.get(a.date);
      const row = m.get(a.personId);
      if (row && c !== undefined) row[c] = a;
    }
    return m;
  }, [rows, assignments, statDates]), (cells) => cells.map((a) => (a ? `${a.code}${a.locked ? '!' : ''}` : '')).join(','));

  // Drag and drop: move a shift to another cell (the target's shift goes back to the source = swap); Ctrl/Alt copies instead.
  const dragFrom = useRef<{ r: number; c: number } | null>(null);
  const dnd = useMemo(() => ({
    start: (r: number, c: number) => { dragFrom.current = { r, c }; },
    drop: (r: number, c: number, copy: boolean) => {
      const from = dragFrom.current; dragFrom.current = null;
      if (!from || (from.r === r && from.c === c)) return;
      const src = cellsByPerson.get(rows[from.r].id)?.[from.c], dst = cellsByPerson.get(rows[r].id)?.[c];
      if (!src) return;
      props.onEdit([
        { rowId: rows[r].id, colId: dates[c], value: src.code },
        { rowId: rows[from.r].id, colId: dates[from.c], value: copy ? src.code : dst?.code ?? null },
      ]);
      props.notify(copy ? `Kopirano: ${src.code}, ${rows[r].displayName}, ${formatDate(dates[c])}.` : dst ? `Zamenjano: ${src.code} ⇄ ${dst.code}.` : `Premaknjeno: ${src.code} → ${rows[r].displayName}, ${formatDate(dates[c])}.`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows, dates, cellsByPerson, props.onEdit, props.notify]);
  const clearRow = (id: string) => {
    const mine = assignments.filter((a) => a.personId === id);
    props.onEdit(mine.map((a) => ({ rowId: id, colId: a.date, value: null })));
    props.notify(`Izpraznjena vrstica: ${nameOfAll(id)} (${mine.length} vpisov). Razveljavi z Ctrl + Z.`);
  };
  const nameOfAll = (id: string) => rows.find((p) => p.id === id)?.displayName ?? id;

  const wishMaps = useMemo(() => {
    const m = new Map<string, Map<string, DayWish[]>>();
    if (!props.showWishes) return m;
    for (const p of rows) {
      const w = wishesForPerson(p.id, dates, allWishes, standing, { notes: isAdmin || me?.id === p.id });
      if (w.size) m.set(p.id, w);
    }
    return m;
  }, [props.showWishes, rows, dates, allWishes, standing, isAdmin, me?.id]);

  const own = useMemo<UnitAssignment[]>(() => assignments.map((a) => ({ personId: a.personId, date: a.date, code: a.code, unit: board.id })), [assignments, board.id]);
  // Rest after a night on the last day of the previous month (same board): `others` carries that day.
  const ruleHits = useMemo(() => {
    const before = others.filter((o) => o.unit === board.id && o.date < dates[0]);
    const rows = [...before, ...assignments];
    // Advisory too: more than 4 shifts in a row (the proposal keeps to it, manual entry did not warn).
    return [...checkRules(rows, types), ...checkConsecutive(rows, types)].filter((v) => v.date.startsWith(month));
  }, [others, board.id, dates, assignments, types, month]);
  const crossHits = useMemo(
    () => crossUnitConflicts([...own, ...others], types).filter((c) => c.units.includes(board.id) && c.date.startsWith(month)),
    [own, others, types, board.id, month],
  );
  const cov = useMemo(() => {
    const union = uniqueAssignments([...own, ...others.filter((a) => a.date.startsWith(month) && !a.post)]);
    return coverage([...board.coverageGroups, ...board.infoGroups], dates, union, types, rules, holidays);
  }, [own, others, month, board.coverageGroups, board.infoGroups, dates, types, rules, holidays]);

  const flagsByPerson = useStableMap(useMemo(() => {
    const m = new Map<string, Map<string, string[]>>();
    const add = (pid: string, date: string, msg: string) => {
      const pm = m.get(pid) ?? new Map<string, string[]>();
      pm.set(date, [...(pm.get(date) ?? []), msg]);
      m.set(pid, pm);
    };
    for (const v of ruleHits) add(v.personId, v.date, v.message);
    for (const v of crossHits) add(v.personId, v.date, v.message);
    return m;
  }, [ruleHits, crossHits]), (pm) => JSON.stringify([...pm]));

  const nameOf = useMemo(() => new Map(rows.map((p) => [p.id, p.displayName])), [rows]);
  const problems = useMemo<Problem[]>(() => {
    const out: Problem[] = [];
    const at = (pid: string, date: string) => ({ r: rowOf.get(pid) ?? -1, c: colOf.get(date) ?? -1 });
    ruleHits.forEach((v, i) => out.push({ key: `r${i}`, group: 'rule', text: `${nameOf.get(v.personId) ?? v.personId}, ${formatDate(v.date)}: ${v.message}`, ...at(v.personId, v.date) }));
    crossHits.forEach((v, i) => out.push({ key: `x${i}`, group: 'rule', text: `${nameOf.get(v.personId) ?? v.personId}, ${formatDate(v.date)}: ${v.message}`, ...at(v.personId, v.date) }));
    for (const g of board.coverageGroups) {
      for (const cell of cov[g]) {
        if (cell.ok) continue;
        const need = cell.max === cell.min ? `${cell.min}` : cell.max === null ? `najmanj ${cell.min}` : `${cell.min}–${cell.max}`;
        out.push({ key: `c${g}${cell.date}`, group: 'cover', text: `${g}, ${formatDate(cell.date)}: ima ${cell.count}, ${cell.level === 'recommended' ? 'priporočeno' : 'zahteva'} ${need}`, r: -1, c: colOf.get(cell.date) ?? -1 });
      }
    }
    if (props.showWishes) {
      for (const a of assignments) {
        const v = wishViolation(wishMaps.get(a.personId)?.get(a.date), tmap.get(a.code));
        if (v && rowOf.has(a.personId)) out.push({ key: `w${a.id}`, group: 'wish', text: `${nameOf.get(a.personId)}, ${formatDate(a.date)}: ${v.message}${v.hard ? '' : ' (zaželeno)'}${a.wishOverride ? `, potrdil(a) ${nameOf.get(a.wishOverride.by) ?? ''}` : ''}`, ...at(a.personId, a.date) });
      }
      out.sort((x, y) => (x.group === 'wish' && y.group === 'wish' ? x.c - y.c : 0));
    }
    return out;
  }, [ruleHits, crossHits, cov, board.coverageGroups, assignments, wishMaps, tmap, rowOf, colOf, nameOf, props.showWishes]);

  const grid = useGridSelection({
    id: GRID_ID, rows: rows.length, cols: dates.length, editable,
    valueAt: (r, c) => cellsByPerson.get(rows[r].id)?.[c]?.code ?? null,
    parse: (text) => {
      const code = normalizeCode(text);
      if (tmap.has(code)) return { value: code };
      const near = types.filter((t) => t.code.startsWith(code.slice(0, 2))).slice(0, 4).map((t) => t.code);
      return { error: `Neznana koda »${code}«. ${near.length ? `Morda: ${near.join(', ')}.` : 'Izberi kodo iz palete.'}` };
    },
    apply: (edits) => props.onEdit(edits.map((e) => ({ rowId: rows[e.r].id, colId: dates[e.c], value: e.value }))),
    undo: props.onUndo, redo: props.onRedo, notify: props.notify,
  });
  const { sel, buf, jump } = grid;
  const b = sel ? bounds(sel) : null;

  const { focus } = props;
  useEffect(() => {
    if (!focus) return;
    const r = rowOf.get(focus.rowId), c = colOf.get(focus.colId);
    if (r !== undefined && c !== undefined) jump(r, c);
    // Only react to a new jump request, not to re-computed maps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  const hints = useMemo(() => {
    if (buf === null) return null;
    const q = normalizeCode(buf);
    return q ? types.filter((t) => t.code.startsWith(q)).slice(0, 6).map((t) => t.code) : null;
  }, [buf, types]);

  const palette = useMemo(() => {
    const mine = types.filter((t) => t.unit && board.units.includes(t.unit));
    const common = types.filter((t) => !t.unit);
    const rest = types.filter((t) => t.unit && !board.units.includes(t.unit) && t.unit !== 'PRIP');
    return { main: [...mine, ...common.filter((t) => t.kind === 'shift'), ...common.filter((t) => t.kind !== 'shift')], rest };
  }, [types, board.units]);

  const jumpTo = (p: Problem) => jump(p.r >= 0 ? p.r : sel?.r ?? 0, p.c);
  const lockSelection = () => {
    const cells = grid.selectedCells();
    if (!cells.length) { props.notify('Najprej izberi celico.', 'info'); return; }
    props.onLock(cells.map((c) => ({ rowId: rows[c.r].id, colId: dates[c.c] })));
  };
  const selText = !sel || !b ? 'Ni izbrane celice' : b.r0 === b.r1 && b.c0 === b.c1
    ? `${rows[sel.r]?.displayName ?? ''}, ${dates[sel.c] ? formatDate(dates[sel.c]) : ''}`
    : `${(b.r1 - b.r0 + 1) * (b.c1 - b.c0 + 1)} celic (${b.r1 - b.r0 + 1} × ${b.c1 - b.c0 + 1})`;

  let r = -1;
  return (
    <div className="sch-editor">
      {editable && (
        <div className={`sch-palette ${sel ? 'has-sel' : ''}`} role="toolbar" aria-label="Paleta kod">
          <span className="note sch-seltext" aria-live="polite">{selText}</span>
          <div className="sch-codes">
            {(moreCodes ? [...palette.main, ...palette.rest] : palette.main).map((t) => (
              <button key={t.code} type="button" className={`sch-code ${cellClass(t)}`} title={t.name} onClick={() => grid.fill(t.code)}>{t.code}</button>
            ))}
            <button type="button" className="sch-code" onClick={() => setMoreCodes((v) => !v)} aria-expanded={moreCodes}>{moreCodes ? 'Manj kod' : 'Več kod'}</button>
          </div>
          <div className="row sch-actions">
            <button type="button" className="small" onClick={() => grid.fill(null)}>Izbriši</button>
            <button type="button" className="small" onClick={lockSelection} title="Zaklenjene celice se ne spreminjajo (tudi generator jih pusti)">Zakleni / odkleni</button>
            <button type="button" className="small" onClick={grid.copy}>Kopiraj</button>
            <button type="button" className="small" onClick={grid.paste}>Prilepi</button>
            <button type="button" className="small" onClick={props.onUndo} disabled={!props.canUndo}>Razveljavi</button>
            <button type="button" className="small" onClick={props.onRedo} disabled={!props.canRedo}>Ponovi</button>
          </div>
        </div>
      )}
      <div className="grid-wrap sch-wrap" role="grid" aria-label={`Mreža urnika ${board.label}. Puščice premikajo izbiro, tipkanje vpiše kodo, Enter potrdi.`}
        aria-activedescendant={grid.activeId} aria-readonly={!editable} aria-rowcount={rows.length} aria-colcount={dates.length} {...grid.wrapProps}>
        <table className="grid sch-grid" role="presentation">
          <thead>
            <tr role="row">
              <th className="name" role="columnheader">Oseba</th>
              {days.map((d, c) => (
                <th key={d.date} role="columnheader" title={d.hol ?? undefined}
                  className={`${d.we ? 'we' : ''} ${d.hol ? 'hol' : ''} ${b && c >= b.c0 && c <= b.c1 ? 'sch-colsel' : ''}`}>
                  {WEEKDAYS_SHORT[weekday(d.date)]}<br />{dayOf(d.date)}
                </th>
              ))}
              {SUMS.map((s, i) => <th key={s} className={i >= SUMS.length - PINNED ? `sum pin p${SUMS.length - 1 - i}` : 'sum'} role="columnheader">{s}</th>)}
            </tr>
          </thead>
          <tbody>
            {sections.map((s) => [
              <tr key={s.label} className="group"><td colSpan={dates.length + 1 + SUMS.length}><span>{s.label} ({s.rows.length})</span></td></tr>,
              ...s.rows.map((p) => {
                r += 1;
                const inSel = b !== null && r >= b.r0 && r <= b.r1;
                const isAct = sel?.r === r;
                return (
                  <Row key={p.id} r={r} person={p} names={nameOf} cells={cellsByPerson.get(p.id)!} days={days} month={month} tmap={tmap} types={types}
                    holidays={holidays} wishes={wishMaps.get(p.id)} flags={flagsByPerson.get(p.id)}
                    selFrom={inSel ? b!.c0 : -1} selTo={inSel ? b!.c1 : -1} act={isAct ? sel!.c : -1}
                    buf={isAct ? buf : null} hints={isAct ? hints : null} onName={props.onPerson}
                    seeBalance={canSeeBalance(isAdmin, me?.id, p.id)} statCells={statCellsByPerson.get(p.id)!} elsewhere={elsewhereHours(adjustments, p.id, month)} editable={editable} dnd={dnd} onClearRow={clearRow} />
                );
              }),
            ])}
            {!rows.length && <tr><td className="name">Ni oseb</td><td colSpan={dates.length + SUMS.length} /></tr>}
          </tbody>
          <tfoot>
            {[...board.coverageGroups, ...board.infoGroups].map((g, i, list) => {
              const info = board.infoGroups.includes(g);
              const rule = info ? undefined : cov[g].find((c) => c.min !== null);
              return (
                <tr key={g} style={{ ['--sch-foot' as string]: list.length - 1 - i }}>
                  <th className="name" scope="row" title={info ? 'Ureja druga enota: samo štetje, brez preverjanja' : undefined}>Št. {g}{rule && <span className="note"> {rule.level === 'recommended' ? 'priporočeno' : 'zahteva'} {rule.max === rule.min ? rule.min : `${rule.min}+`}</span>}{info && <span className="note"> druga enota</span>}</th>
                  {cov[g].map((c) => (
                    <td key={c.date} className={c.ok || info ? '' : c.level === 'recommended' ? 'soft' : 'bad'}
                      title={info || c.min === null ? `${g}, ${formatDate(c.date)}: ${c.count}` : `${g}, ${formatDate(c.date)}: ima ${c.count}, ${c.level === 'recommended' ? 'priporočeno' : 'zahteva'} ${c.max === c.min ? c.min : c.max === null ? `najmanj ${c.min}` : `${c.min}–${c.max}`}`}>
                      {c.count}
                    </td>
                  ))}
                  <td colSpan={SUMS.length} />
                </tr>
              );
            })}
          </tfoot>
        </table>
      </div>
      <div className="sch-below">
        <div className="panel">
          <h3>Kršitve</h3>
          <ProblemList problems={problems} onJump={jumpTo} />
        </div>
        <div className="panel">
          <h3>Legenda</h3>
          <ul className="sch-legend">
              <li><i className="sch-swapopen" /> odprta menjava (čaka odločitev)</li>
            {props.showWishes && <>
              <li><i className="sch-w-no" /> ne more (X, ne dnevne, ne nočne)</li>
              <li><i className="sch-w-want" /> želi izmeno</li>
              <li><i className="sch-w-free" /> prosi za prosto</li>
              <li><i className="sch-w-away" /> dopust, izobraževanje, zunanja obveznost</li>
              <li><i className="sch-viol" /> vpis proti želji (črtkano: zaželeno)</li>
              <li><b className="sch-over-key">!</b> vpisano mimo želje (ostane označeno)</li>
            </>}
            <li><i className="sch-w-away" /> črke v praznih celicah: X ne more, XD/XN ne dan/noč, F prosto, LD dopust, SI izobraževanje, BS bolniška, EXT zunanja obveznost, +D/+N želi dan/noč</li>
            <li><i className="sch-bad" /> kršitev trdega pravila ali konflikt z drugo enoto</li>
            <li><i className="sch-lock c-day" /> zaklenjena celica</li>
          </ul>
          {editable && <p className="note">Povleci izmeno v drugo celico za zamenjavo (ob držanju Ctrl ali Alt se kopira). Tipke: puščice, Shift + puščice za obseg, koda + Enter ali Tab, Delete, Ctrl/Cmd + C, V, Z in Shift + Z. Koda ob izbranem obsegu zapolni cel obseg.</p>}
          <p className="note">Vrstice PA1D, PA2D, PAN in POD štejejo vpise iz obeh urnikov (ta različica in zadnja objavljena različica druge enote); enak vpis v obeh šteje enkrat.</p>
        </div>
      </div>
    </div>
  );
}
