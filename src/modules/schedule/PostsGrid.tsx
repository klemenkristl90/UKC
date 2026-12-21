// Editor grid for 'posts' layout units (pripravniki): days in rows, work posts in columns, a person in each cell.
import { useSession } from '@/auth/session';
import { canSeeBalance } from '@/domain/permissions';
import { memo, useEffect, useMemo } from 'react';
import { useTable } from '@/data/db';
import { dayOf, formatDate, isWeekend, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import { personMonthStats } from '@/domain/hours';
import { sortedPosts } from '@/domain/posts';
import { checkRules } from '@/domain/rules';
import type { Board } from '@/domain/schedule';
import { crossUnitConflicts, type UnitAssignment } from '@/domain/scheduleConflicts';
import type { Assignment, Person, WorkPost } from '@/domain/types';
import type { CellEdit } from './editor';
import { ProblemList, useStableMap, type Problem } from './shared';
import { bounds, useGridSelection } from './useGridSelection';

const GRID_ID = 'schq';
type Cells = (Assignment | undefined)[];

interface RowProps {
  r: number;
  date: string;
  we: boolean;
  hol: string | null;
  cells: Cells;
  names: Map<string, string>;
  flags: Map<string, string[]> | undefined;
  selFrom: number;
  selTo: number;
  act: number;
  buf: string | null;
  hints: string[] | null;
}

const Row = memo(function Row(p: RowProps) {
  return (
    <tr role="row" className={p.we || p.hol ? 'sch-offday' : ''}>
      <th className={`name ${p.hol ? 'hol' : ''}`} role="rowheader" scope="row" title={p.hol ?? undefined}>
        {dayOf(p.date)}. <span className="note">{WEEKDAYS_SHORT[weekday(p.date)]}</span>
      </th>
      {p.cells.map((a, c) => {
        const flags = a ? p.flags?.get(a.personId) : undefined;
        const selected = c >= p.selFrom && c <= p.selTo;
        const active = c === p.act;
        let cls = a ? (a.code === 'PRN' ? 'c-night' : a.code === 'PRP' ? 'c-ezp' : 'c-day') : p.we || p.hol ? 'we' : '';
        if (flags) cls += ' sch-bad';
        if (a?.locked) cls += ' sch-lock';
        if (selected) cls += ' sch-sel';
        if (active) cls += ' sch-act';
        const tip = [...(a?.locked ? ['Zaklenjeno'] : []), ...(flags ?? [])];
        return (
          <td key={c} id={`${GRID_ID}-${p.r}-${c}`} role="gridcell" data-r={p.r} data-c={c} className={cls}
            aria-selected={selected || undefined} title={tip.length ? tip.join('\n') : undefined}>
            {active && p.buf !== null ? (
              <>
                <span className="sch-buf">{p.buf}</span>
                {p.hints && p.hints.length > 0 && (
                  <span className="sch-hints" aria-hidden="true">{p.hints.map((h, i) => <span key={h} className={i === 0 ? 'first' : ''}>{h}</span>)}</span>
                )}
              </>
            ) : a ? p.names.get(a.personId) ?? a.personId : ''}
          </td>
        );
      })}
    </tr>
  );
});

export interface PostsGridProps {
  board: Board;
  month: string;
  dates: string[];
  /** People who can be written into cells. */
  persons: Person[];
  assignments: Assignment[];
  others: UnitAssignment[];
  editable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onEdit: (edits: CellEdit[]) => void;
  onLock: (cells: { rowId: string; colId: string }[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  onPerson: (id: string) => void;
  notify: (message: string, tone?: 'err' | 'info') => void;
  focus: { rowId: string; colId: string; n: number } | null;
}

/** "Pripravnik 07" -> "Prip. 07": the cells are narrow. */
const shortName = (p: Person) => p.displayName.replace(/^Pripravnik /, 'Prip. ');

export function PostsGrid(props: PostsGridProps) {
  const { board, month, dates, assignments, others, editable, persons } = props;
  const { person: me, isAdmin } = useSession();
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const allPosts = useTable('posts');
  const posts = useMemo<WorkPost[]>(() => sortedPosts(allPosts, board.unit), [allPosts, board.unit]);
  const sections = useMemo(() => {
    const out: { section: string; n: number }[] = [];
    for (const p of posts) {
      const last = out[out.length - 1];
      if (last && last.section === p.section) last.n += 1; else out.push({ section: p.section, n: 1 });
    }
    return out;
  }, [posts]);
  const colOf = useMemo(() => new Map(posts.map((p, i) => [p.id, i])), [posts]);
  const rowOf = useMemo(() => new Map(dates.map((d, i) => [d, i])), [dates]);
  const hol = useMemo(() => new Map(holidays.map((h) => [h.date, h.name])), [holidays]);
  const names = useMemo(() => new Map(persons.map((p) => [p.id, shortName(p)])), [persons]);
  const fullNames = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);

  const cellsByDate = useStableMap(useMemo(() => {
    const m = new Map<string, Cells>(dates.map((d) => [d, new Array<Assignment | undefined>(posts.length).fill(undefined)]));
    for (const a of assignments) {
      const c = a.post ? colOf.get(a.post) : undefined;
      const row = m.get(a.date);
      if (row && c !== undefined) row[c] = a;
    }
    return m;
  }, [dates, posts, assignments, colOf]), (cells) => cells.map((a) => (a ? `${a.personId}${a.locked ? '!' : ''}` : '')).join(','));

  const ruleHits = useMemo(() => checkRules(assignments, types), [assignments, types]);
  const crossHits = useMemo(() => {
    const own = assignments.map((a) => ({ personId: a.personId, date: a.date, code: a.code, post: a.post, unit: board.id }));
    return crossUnitConflicts([...own, ...others], types).filter((c) => c.units.includes(board.id) && c.date.startsWith(month));
  }, [assignments, others, types, board.id, month]);

  /** date -> personId -> messages */
  const flagsByDate = useStableMap(useMemo(() => {
    const m = new Map<string, Map<string, string[]>>();
    for (const v of [...ruleHits, ...crossHits]) {
      const dm = m.get(v.date) ?? new Map<string, string[]>();
      dm.set(v.personId, [...(dm.get(v.personId) ?? []), v.message]);
      m.set(v.date, dm);
    }
    return m;
  }, [ruleHits, crossHits]), (dm) => JSON.stringify([...dm]));

  const problems = useMemo<Problem[]>(() => [...ruleHits, ...crossHits].map((v, i) => {
    const a = assignments.find((x) => x.personId === v.personId && x.date === v.date);
    return {
      key: `p${i}`, group: 'rule' as const, text: `${fullNames.get(v.personId) ?? v.personId}, ${formatDate(v.date)}: ${v.message}`,
      r: rowOf.get(v.date) ?? -1, c: a?.post ? colOf.get(a.post) ?? 0 : 0,
    };
  }), [ruleHits, crossHits, assignments, fullNames, rowOf, colOf]);

  const search = (text: string): Person[] => {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    const starts = persons.filter((p) => p.displayName.toLowerCase().startsWith(q) || p.lastName.toLowerCase().startsWith(q));
    const rest = persons.filter((p) => !starts.includes(p) && p.displayName.toLowerCase().includes(q));
    return [...starts, ...rest];
  };

  const grid = useGridSelection({
    id: GRID_ID, rows: dates.length, cols: posts.length, editable,
    valueAt: (r, c) => cellsByDate.get(dates[r])?.[c]?.personId ?? null,
    parse: (text) => {
      const hit = search(text)[0];
      return hit ? { value: hit.id } : { error: `Ni osebe »${text.trim()}« med pripravniki. Vpiši del imena ali številko.` };
    },
    apply: (edits) => props.onEdit(edits.map((e) => ({ rowId: dates[e.r], colId: posts[e.c].id, value: e.value }))),
    undo: props.onUndo, redo: props.onRedo, notify: props.notify,
  });
  const { sel, buf, jump } = grid;
  const b = sel ? bounds(sel) : null;

  const { focus } = props;
  useEffect(() => {
    if (!focus) return;
    const r = rowOf.get(focus.rowId), c = colOf.get(focus.colId);
    if (r !== undefined && c !== undefined) jump(r, c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  const hints = useMemo(() => (buf === null ? null : search(buf).slice(0, 6).map((p) => p.displayName)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buf, persons]);

  const summary = useMemo(() => persons.map((p) => ({
    p, s: personMonthStats(p, month, assignments.filter((a) => a.personId === p.id), types, holidays),
  })).filter((x) => x.s.shifts > 0 || x.p.category === 'pripravnik'), [persons, month, assignments, types, holidays]);

  const lockSelection = () => {
    const cells = grid.selectedCells();
    if (!cells.length) { props.notify('Najprej izberi celico.', 'info'); return; }
    props.onLock(cells.map((c) => ({ rowId: dates[c.r], colId: posts[c.c].id })));
  };
  const selText = !sel || !b ? 'Ni izbrane celice' : b.r0 === b.r1 && b.c0 === b.c1
    ? `${formatDate(dates[sel.r])}, ${posts[sel.c]?.label ?? ''}`
    : `${(b.r1 - b.r0 + 1) * (b.c1 - b.c0 + 1)} celic`;

  return (
    <div className="sch-editor">
      {editable && (
        <div className="sch-palette" role="toolbar" aria-label="Paleta oseb">
          <span className="note sch-seltext" aria-live="polite">{selText}</span>
          <div className="sch-codes">
            {persons.filter((p) => p.category === 'pripravnik').map((p) => (
              <button key={p.id} type="button" className="sch-code" title={p.displayName} onClick={() => grid.fill(p.id)}>{shortName(p)}</button>
            ))}
          </div>
          <div className="row sch-actions">
            <button type="button" className="small" onClick={() => grid.fill(null)}>Izbriši</button>
            <button type="button" className="small" onClick={lockSelection}>Zakleni / odkleni</button>
            <button type="button" className="small" onClick={grid.copy}>Kopiraj</button>
            <button type="button" className="small" onClick={grid.paste}>Prilepi</button>
            <button type="button" className="small" onClick={props.onUndo} disabled={!props.canUndo}>Razveljavi</button>
            <button type="button" className="small" onClick={props.onRedo} disabled={!props.canRedo}>Ponovi</button>
          </div>
        </div>
      )}
      <div className="grid-wrap sch-wrap" role="grid" aria-label="Mreža pripravnikov: dnevi v vrsticah, delovišča v stolpcih. Tipkanje imena poišče osebo, Enter potrdi."
        aria-activedescendant={grid.activeId} aria-readonly={!editable} {...grid.wrapProps}>
        <table className="grid sch-grid sch-posts" role="presentation">
          <thead>
            <tr role="row" className="sch-sections">
              <th className="name" rowSpan={2} role="columnheader">Dan</th>
              {sections.map((s) => <th key={s.section} colSpan={s.n} role="columnheader">{s.section}</th>)}
            </tr>
            <tr role="row" className="sch-postrow">
              {posts.map((p, c) => (
                <th key={p.id} role="columnheader" className={b && c >= b.c0 && c <= b.c1 ? 'sch-colsel' : ''}>
                  {p.label}<br /><span className="note">{p.start && p.end ? `${p.start}–${p.end}` : ''}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dates.map((d, r) => {
              const inSel = b !== null && r >= b.r0 && r <= b.r1;
              const isAct = sel?.r === r;
              return (
                <Row key={d} r={r} date={d} we={isWeekend(d)} hol={hol.get(d) ?? null} cells={cellsByDate.get(d)!} names={names}
                  flags={flagsByDate.get(d)} selFrom={inSel ? b!.c0 : -1} selTo={inSel ? b!.c1 : -1} act={isAct ? sel!.c : -1}
                  buf={isAct ? buf : null} hints={isAct ? hints : null} />
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="sch-below">
        <div className="panel">
          <h3>Kršitve</h3>
          <ProblemList problems={problems} onJump={(p) => jump(p.r, p.c)} />
          {editable && <p className="note">Tipke: puščice, Shift + puščice za obseg, del imena ali številka + Enter ali Tab, Delete, Ctrl/Cmd + C, V, Z in Shift + Z.</p>}
        </div>
        <div className="panel">
          <h3>Pregled po osebah</h3>
          <div className="sch-scroll">
            <table className="plain sch-summary">
              <thead><tr><th>Oseba</th><th>Izmene</th><th>Ure</th><th>Obveza</th><th>Saldo</th><th>Nočne</th><th>Vikendi</th></tr></thead>
              <tbody>
                {summary.map(({ p, s }) => (
                  <tr key={p.id}>
                    <td><button type="button" className="sch-name" onClick={() => props.onPerson(p.id)}>{p.displayName}</button></td>
                    <td>{s.shifts}</td>
                    {canSeeBalance(isAdmin, me?.id, p.id)
                      ? <><td>{s.hours}</td><td>{s.obligation}</td><td className={s.balance < 0 ? 'red' : ''}>{s.balance > 0 ? '+' : ''}{s.balance}</td></>
                      : <><td>–</td><td>–</td><td>–</td></>}<td>{s.nights}</td><td>{s.weekendShifts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
