// Schedule editor page: month / unit / version pickers, version workflow and the grid of the chosen unit.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { coverage } from '@/domain/coverage';
import { addDays, addMonths, formatDate, formatMonth, monthDates } from '@/domain/dates';
import { checkRules } from '@/domain/rules';
import {
  BOARDS, type Board, type BoardId, boardPersons, canEditBoard, diffAssignments, latestPublished, latestVersion,
} from '@/domain/schedule';
import { crossUnitConflicts, uniqueAssignments, type UnitAssignment } from '@/domain/scheduleConflicts';
import type { Assignment, ScheduleVersion } from '@/domain/types';
import { emptyStack, pushChange, redo, undo, type UndoStack } from '@/domain/undoStack';
import {
  applyBatch, buildBatch, buildLockBatch, createDraft, deleteDraft, publishVersion, setVersionStatus, type Batch, type CellEdit,
} from './editor';
import { JointView } from './JointView';
import { PeopleGrid } from './PeopleGrid';
import { PersonPanel } from './PersonPanel';
import { PostsGrid } from './PostsGrid';
import { Dialog, GroupFilter, groupOfCategory, inGroup, type PersonGroup } from './shared';
import { today } from './today';
import { isRostered } from '@/domain/persons';
import { canSeeBalance } from '@/domain/permissions';

const STATUS = { draft: 'osnutek', review: 'v pregledu', published: 'objavljen' } as const;
type View = BoardId | 'ALL';
type DialogKind = null | 'new' | 'publish' | 'compare' | 'delete';
interface Toast { text: string; tone: 'err' | 'info'; n: number }

export function SchedulePage() {
  const { account, person, isAdmin, hasRole } = useSession();
  // The head is notified when a draft goes to review (editor.ts), so they may read versions in review.
  const reviewer = hasRole('head');
  const me = person?.id ?? 'unknown';
  const persons = useTable('persons');
  const versions = useTable('versions');
  const all = useTable('assignments');
  const posts = useTable('posts');
  const types = useTable('shiftTypes');
  const periods = useTable('periods');

  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [view, setView] = useState<View>('EZB');
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [stacks, setStacks] = useState<Record<string, UndoStack<Batch>>>({});
  const [extra, setExtra] = useState<Record<string, string[]>>({});
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [panel, setPanel] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [focus, setFocus] = useState<{ rowId: string; colId: string; n: number } | null>(null);
  const stacksRef = useRef(stacks);
  stacksRef.current = stacks;

  const notify = useCallback((text: string, tone: 'err' | 'info' = 'info') => setToast({ text, tone, n: Date.now() + Math.random() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.tone === 'err' ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const board = view === 'ALL' ? null : BOARDS.find((b) => b.id === view)!;
  const canEdit = !!board && canEditBoard(account, board);
  const canEditFn = useCallback((b: Board) => canEditBoard(account, b), [account]);
  const dates = useMemo(() => monthDates(month), [month]);
  const key = `${view}|${month}`;

  const months = useMemo(() => {
    const set = new Set<string>([...periods.map((p) => p.month), ...versions.map((v) => v.month), month]);
    const base = today().slice(0, 7);
    for (let i = -1; i <= 3; i++) set.add(addMonths(base, i));
    return [...set].sort();
  }, [periods, versions, month]);

  // Versions of this board and month the user may see: editors all, the head also those in review, others only published ones.
  const visible = useMemo(() => {
    if (!board) return [];
    return versions.filter((v) => v.month === month && v.unit === board.unit && (canEdit || v.status === 'published' || (reviewer && v.status === 'review')))
      .sort((a, b) => b.number - a.number);
  }, [versions, month, board, canEdit, reviewer]);
  const latest = board ? latestVersion(versions, month, board.unit) : undefined;
  const published = board ? latestPublished(versions, month, board.unit) : undefined;
  const version: ScheduleVersion | undefined = visible.find((v) => v.id === picked[key]) ?? (canEdit ? visible[0] : published ?? visible[0]);
  const isLatest = !!version && version.id === latest?.id;
  const editable = canEdit && isLatest;

  const assignments = useMemo(() => (version ? all.filter((a) => a.versionId === version.id) : []), [all, version]);
  /**
   * Latest published entries of the other boards in this month, plus the last day of the previous month
   * from every board (also this one), so a night on the 31st is checked against a day shift on the 1st.
   */
  const others = useMemo<UnitAssignment[]>(() => {
    if (!board) return [];
    const unitOf = new Map<string, string>();
    const prevMonth = addMonths(month, -1);
    const prevDay = addDays(`${month}-01`, -1);
    const prevIds = new Set<string>();
    for (const b of BOARDS) {
      const pv = latestPublished(versions, prevMonth, b.unit);
      if (pv) { unitOf.set(pv.id, b.id); prevIds.add(pv.id); }
      if (b.id === board.id) continue;
      const v = latestPublished(versions, month, b.unit);
      if (v) unitOf.set(v.id, b.id);
    }
    return all.filter((a) => unitOf.has(a.versionId) && (!prevIds.has(a.versionId) || a.date === prevDay))
      .map((a) => ({ personId: a.personId, date: a.date, code: a.code, post: a.post, unit: unitOf.get(a.versionId)! }));
  }, [all, versions, month, board]);

  const rowPersons = useMemo(
    () => (board ? boardPersons(persons, board, assignments.map((a) => a.personId), extra[key] ?? []) : []),
    [persons, board, assignments, extra, key],
  );
  const addable = useMemo(() => {
    const have = new Set(rowPersons.map((p) => p.id));
    return persons.filter((p) => isRostered(p) && !have.has(p.id) && p.category !== 'pripravnik');
  }, [persons, rowPersons]);

  const [groupPick, setGroupPick] = useState<PersonGroup | null>(null);
  const group = groupPick ?? groupOfCategory(person?.category);
  // Never the whole schedule: one group of people; people with no entries in this version are not shown (unless added by hand).
  const shownPersons = useMemo(() => {
    const used = new Set(assignments.map((a) => a.personId));
    const manual = new Set(extra[key] ?? []);
    return rowPersons.filter((p) => inGroup(p, group) && (used.has(p.id) || manual.has(p.id)));
  }, [rowPersons, assignments, extra, key, group]);
  const groupCounts = useMemo(() => {
    const used = new Set(assignments.map((a) => a.personId));
    const c: Partial<Record<PersonGroup, number>> = {};
    for (const g of ['specialist', 'specializant', 'guest'] as PersonGroup[]) c[g] = rowPersons.filter((p) => inGroup(p, g) && used.has(p.id)).length;
    return c;
  }, [rowPersons, assignments]);

  const postPersons = useMemo(() => {
    const used = new Set(assignments.map((a) => a.personId));
    return rowPersons.filter((p) => p.category === 'pripravnik' || used.has(p.id));
  }, [rowPersons, assignments]);

  const stack = version ? stacks[version.id] ?? emptyStack<Batch>() : emptyStack<Batch>();
  const setStack = (id: string, s: UndoStack<Batch>) => setStacks((cur) => ({ ...cur, [id]: s }));

  /** The version edits go to. Editing a published version starts a new sub-version instead of changing it. */
  const target = (): ScheduleVersion | null => {
    if (!board || !canEdit) { notify('Tega urnika ne smeš urejati.'); return null; }
    if (!version) { notify('Za ta mesec še ni urnika. Najprej ustvari nov osnutek.'); return null; }
    if (!isLatest) { notify(`Ureja se samo zadnja različica (v${latest?.number}). Ta je starejša in je samo za branje.`); return null; }
    if (version.status !== 'published') return version;
    const next = createDraft(board, month, me, version);
    setPicked((p) => ({ ...p, [key]: next.id }));
    notify(`Objavljena različica v${version.number} ostane nespremenjena. Spremembe gredo v podrazličico v${next.number}; zaposleni jo vidijo po objavi.`);
    return next;
  };

  const onEdit = (edits: CellEdit[]) => {
    if (!board) return;
    const v = target();
    if (!v) return;
    const { batch, skippedLocked } = buildBatch(v.id, board.layout, edits, posts);
    if (batch.length) {
      applyBatch(batch, 'do');
      setStack(v.id, pushChange(stacksRef.current[v.id] ?? emptyStack<Batch>(), batch));
    }
    if (skippedLocked) notify(`${skippedLocked === 1 ? 'Zaklenjena celica ni bila spremenjena' : `Zaklenjenih celic (${skippedLocked}) nisem spreminjal`}. Najprej jo odkleni.`, 'err');
  };
  const onLock = (cells: { rowId: string; colId: string }[]) => {
    if (!board) return;
    const v = target();
    if (!v) return;
    const batch = buildLockBatch(v.id, board.layout, cells);
    if (!batch.length) { notify('Zakleneš lahko samo izpolnjene celice.'); return; }
    applyBatch(batch, 'do');
    setStack(v.id, pushChange(stacksRef.current[v.id] ?? emptyStack<Batch>(), batch));
    notify(batch[0].after?.locked ? `Zaklenjeno: ${batch.length} celic.` : `Odklenjeno: ${batch.length} celic.`);
  };
  const onUndo = () => {
    if (!version) return;
    const res = undo(stacksRef.current[version.id] ?? emptyStack<Batch>());
    if (!res) { notify('Ni česa razveljaviti.'); return; }
    applyBatch(res.change, 'undo');
    setStack(version.id, res.stack);
  };
  const onRedo = () => {
    if (!version) return;
    const res = redo(stacksRef.current[version.id] ?? emptyStack<Batch>());
    if (!res) { notify('Ni česa ponoviti.'); return; }
    applyBatch(res.change, 'do');
    setStack(version.id, res.stack);
  };

  const nameOf = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);
  const valueLabel = useCallback(
    (v: string | null) => (v === null ? 'prazno' : board?.layout === 'posts' ? nameOf.get(v) ?? v : v),
    [board, nameOf],
  );
  const showWishes = canEdit;
  const gridProps = board && version ? {
    board, month, dates, assignments, others, editable, canUndo: stack.past.length > 0, canRedo: stack.future.length > 0,
    onEdit, onLock, onUndo, onRedo, onPerson: setPanel, notify, focus,
  } : null;

  return (
    <section className="sch-page">
      <div className="sch-bar">
        <h2>Urnik, {formatMonth(month)}</h2>
        <div className="row">
          <button type="button" className="small" onClick={() => setMonth(addMonths(month, -1))} aria-label="Prejšnji mesec">‹</button>
          <label className="sch-vh" htmlFor="sch-month">Mesec</label>
          <select id="sch-month" className="small" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
          </select>
          <button type="button" className="small" onClick={() => setMonth(addMonths(month, 1))} aria-label="Naslednji mesec">›</button>
        </div>
      </div>
      <div className="sch-units" role="tablist" aria-label="Enota">
        {BOARDS.map((b) => (
          <button key={b.id} type="button" role="tab" aria-selected={view === b.id} className={view === b.id ? 'on' : ''} onClick={() => setView(b.id)}>{b.label}</button>
        ))}
        <button type="button" role="tab" aria-selected={view === 'ALL'} className={view === 'ALL' ? 'on' : ''} onClick={() => setView('ALL')}>Skupni pogled</button>
      </div>

      {board && (
        <div className="sch-versionbar">
          <div className="row">
            {visible.length > 0 && (
              <>
                <label className="note" htmlFor="sch-version">Različica</label>
                <select id="sch-version" className="small" value={version?.id ?? ''} onChange={(e) => setPicked((p) => ({ ...p, [key]: e.target.value }))}>
                  {visible.map((v) => <option key={v.id} value={v.id}>v{v.number}, {STATUS[v.status]}</option>)}
                </select>
              </>
            )}
            {version && <span className={`badge ${version.status === 'published' ? '' : 'red'}`}>{STATUS[version.status]}</span>}
            {version?.publishedAt && <span className="note">objavljeno {formatDate(version.publishedAt.slice(0, 10))}</span>}
            {!canEdit && <span className="note">Samo za branje (objavljene različice).</span>}
            {canEdit && version && !isLatest && <span className="note">Starejša različica, samo za branje.</span>}
          </div>
          {canEdit && (
            <div className="row">
              {version && version.status === 'draft' && isLatest && <button type="button" className="small" onClick={() => { setVersionStatus(version, 'review', me); notify('Osnutek je poslan v pregled.'); }}>Pošlji v pregled</button>}
              {version && version.status === 'review' && isLatest && <button type="button" className="small" onClick={() => { setVersionStatus(version, 'draft', me); notify('Vrnjeno v osnutek.'); }}>Vrni v osnutek</button>}
              {version && version.status !== 'published' && isLatest && <button type="button" className="small pri" onClick={() => setDialog('publish')}>Objavi</button>}
              {visible.length > 1 && <button type="button" className="small" onClick={() => setDialog('compare')}>Primerjaj različici</button>}
              {(!latest || latest.status === 'published') && <button type="button" className="small" onClick={() => setDialog('new')}>Nov osnutek</button>}
              {version && version.status !== 'published' && isLatest && <button type="button" className="small" onClick={() => setDialog('delete')}>Izbriši osnutek</button>}
              {board.layout === 'people' && version && editable && addable.length > 0 && (
                <>
                  <label className="sch-vh" htmlFor="sch-add">Dodaj osebo v mrežo</label>
                  <select id="sch-add" className="small" value="" onChange={(e) => { if (e.target.value) setExtra((x) => ({ ...x, [key]: [...(x[key] ?? []), e.target.value] })); }}>
                    <option value="">Dodaj osebo v mrežo …</option>
                    {addable.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
                  </select>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {board && version?.status === 'published' && editable && (
        <p className="note">Objavljeno. Prva sprememba ustvari podrazličico v{version.number + 1}; objavljena v{version.number} ostane takšna, kot je, dokler ne objaviš popravka.</p>
      )}
      {board && version && version.status !== 'published' && published && (
        <p className="note">Zaposleni trenutno vidijo objavljeno v{published.number}. Ta različica (v{version.number}) jo zamenja ob objavi.</p>
      )}

      {view === 'ALL' && <JointView month={month} dates={dates} canEdit={canEditFn} onPerson={setPanel} />}
      {board && !version && (
        <div className="placeholder">
          <p><b>{canEdit ? 'Za ta mesec še ni urnika.' : 'Urnik za ta mesec še ni objavljen.'}</b></p>
          {canEdit && <button type="button" className="pri" onClick={() => setDialog('new')}>Nov osnutek</button>}
        </div>
      )}
      {gridProps && board!.layout === 'people' && <><GroupFilter value={group} onChange={setGroupPick} counts={groupCounts} /><PeopleGrid {...gridProps} persons={shownPersons} showWishes={showWishes} /></>}
      {gridProps && board!.layout === 'posts' && <PostsGrid {...gridProps} persons={postPersons} />}

      {panel && (
        <PersonPanel personId={panel} month={month} assignments={view === 'ALL' ? [] : assignments}
          versionLabel={version && view !== 'ALL' ? `${board!.id} v${version.number} (${STATUS[version.status]})` : 'skupni pogled'}
          showWishes={isAdmin || canEdit || panel === person?.id} canEditNote={isAdmin || canEdit} isAdmin={isAdmin} showBalance={canSeeBalance(isAdmin, person?.id, panel)} onClose={() => setPanel(null)} />
      )}

      {dialog === 'new' && board && (
        <NewDraftDialog board={board} month={month} published={published} onClose={() => setDialog(null)}
          onCreate={(copy) => {
            const v = createDraft(board, month, me, copy ? published : undefined);
            setPicked((p) => ({ ...p, [key]: v.id }));
            setDialog(null);
            notify(`Ustvarjen osnutek v${v.number}.`);
          }} />
      )}
      {dialog === 'delete' && board && version && (
        <Dialog title="Izbriši osnutek" onClose={() => setDialog(null)}>
          <p>Izbrišem osnutek v{version.number} za {board.label}, {formatMonth(month)}, z vsemi vpisi ({assignments.length})? Objavljene različice ostanejo.</p>
          <div className="row">
            <button type="button" className="pri" onClick={() => { deleteDraft(version, me); setDialog(null); notify(`Osnutek v${version.number} je izbrisan.`); }}>Izbriši osnutek</button>
            <button type="button" onClick={() => setDialog(null)}>Prekliči</button>
          </div>
        </Dialog>
      )}
      {dialog === 'publish' && board && version && (
        <PublishDialog board={board} version={version} previous={published} assignments={assignments} others={others}
          people={rowPersons.length} dates={dates} onClose={() => setDialog(null)}
          onPublish={() => {
            const res = publishVersion(version, board, rowPersons, valueLabel, me);
            setDialog(null);
            notify(`Objavljeno: v${version.number}. Obveščenih ${res.notified} oseb${res.changes ? `, sprememb v dnevniku: ${res.changes}` : ''}.`);
          }} />
      )}
      {dialog === 'compare' && board && (
        <CompareDialog board={board} versions={visible} current={version} all={all} label={valueLabel} names={nameOf}
          postLabel={(id) => posts.find((p) => p.id === id)?.label ?? id} onClose={() => setDialog(null)}
          onJump={(rowId, colId) => { setDialog(null); setFocus({ rowId, colId, n: Date.now() }); }} />
      )}
      <div className="sch-toast-wrap" role="status" aria-live="polite">
        {toast && <div key={toast.n} className={`sch-toast ${toast.tone}`}>{toast.text}</div>}
      </div>
      {types.length === 0 && <p className="red">Šifrant kod je prazen.</p>}
    </section>
  );
}

function NewDraftDialog({ board, month, published, onClose, onCreate }: {
  board: Board; month: string; published: ScheduleVersion | undefined; onClose: () => void; onCreate: (copy: boolean) => void;
}) {
  const [copy, setCopy] = useState(!!published);
  return (
    <Dialog title="Nov osnutek" onClose={onClose}>
      <p>{board.label}, {formatMonth(month)}</p>
      <fieldset className="sch-radio">
        <legend>Začni z</legend>
        <label><input type="radio" name="sch-new" checked={!copy} onChange={() => setCopy(false)} /> praznim urnikom</label>
        <label className={published ? '' : 'sch-off'}>
          <input type="radio" name="sch-new" checked={copy} disabled={!published} onChange={() => setCopy(true)} />{' '}
          kopijo objavljene različice{published ? ` v${published.number}` : ' (ni objavljene)'}
        </label>
      </fieldset>
      <div className="row">
        <button type="button" className="pri" onClick={() => onCreate(copy)}>Ustvari osnutek</button>
        <button type="button" onClick={onClose}>Prekliči</button>
      </div>
    </Dialog>
  );
}

function PublishDialog({ board, version, previous, assignments, others, people, dates, onClose, onPublish }: {
  board: Board; version: ScheduleVersion; previous: ScheduleVersion | undefined; assignments: Assignment[]; others: UnitAssignment[];
  people: number; dates: string[]; onClose: () => void; onPublish: () => void;
}) {
  const types = useTable('shiftTypes');
  const rules = useTable('coverageRules');
  const holidays = useTable('holidays');
  const all = useTable('assignments');
  const check = useMemo(() => {
    const own = assignments.map((a) => ({ personId: a.personId, date: a.date, code: a.code, post: a.post, unit: board.id as string }));
    // Rest after a night on the last day of the previous month (same board) counts too.
    const before = others.filter((o) => o.unit === board.id && o.date < dates[0]);
    const hard = checkRules([...before, ...assignments], types).filter((v) => v.date.startsWith(version.month)).length
      + crossUnitConflicts([...own, ...others], types).filter((c) => c.units.includes(board.id) && c.date.startsWith(version.month)).length;
    const cov = coverage(board.coverageGroups, dates, uniqueAssignments([...own, ...others.filter((o) => !o.post)]), types, rules, holidays);
    const gaps = Object.values(cov).flat().filter((c) => !c.ok).length;
    const changes = previous ? diffAssignments(all.filter((a) => a.versionId === previous.id), assignments, board.layout).length : null;
    return { hard, gaps, changes };
  }, [assignments, others, types, rules, holidays, all, board, dates, previous, version.month]);
  return (
    <Dialog title="Objava urnika" onClose={onClose}>
      <p><b>{board.label}, {formatMonth(version.month)}, v{version.number}</b></p>
      <ul className="sch-checklist">
        <li className={check.hard ? 'red' : 'ok'}>{check.hard ? `${check.hard} kršitev trdih pravil (počitek, dvojna zasedba, konflikt z drugo enoto)` : 'Ni kršitev trdih pravil'}</li>
        {board.coverageGroups.length > 0 && <li className={check.gaps ? 'red' : 'ok'}>{check.gaps ? `Pokritost ne ustreza pravilom: ${check.gaps} (skupina in dan)` : 'Pokritost ustreza pravilom'}</li>}
        <li>{assignments.length} vpisov, obvestilo dobi {people} oseb</li>
        {check.changes !== null && <li>Spremenjenih celic glede na objavljeno v{previous!.number}: {check.changes}. Vsaka gre v dnevnik sprememb.</li>}
      </ul>
      {(check.hard > 0 || check.gaps > 0) && <p className="note">Objava je mogoča tudi s kršitvami, vendar jih prej preveri v seznamu pod mrežo.</p>}
      <p className="note">Po objavi ta različica postane tista, ki jo vidijo zaposleni. Poznejši popravki ustvarijo novo podrazličico.</p>
      <div className="row">
        <button type="button" className="pri" onClick={onPublish}>Objavi v{version.number}</button>
        <button type="button" onClick={onClose}>Prekliči</button>
      </div>
    </Dialog>
  );
}

function CompareDialog({ board, versions, current, all, label, names, postLabel, onClose, onJump }: {
  board: Board; versions: ScheduleVersion[]; current: ScheduleVersion | undefined; all: Assignment[]; label: (v: string | null) => string;
  names: Map<string, string>; postLabel: (id: string) => string; onClose: () => void; onJump: (rowId: string, colId: string) => void;
}) {
  const newer0 = current ?? versions[0];
  const older0 = versions.find((v) => v.number < newer0.number) ?? versions.find((v) => v.id !== newer0.id) ?? newer0;
  const [a, setA] = useState(older0.id);
  const [b, setB] = useState(newer0.id);
  const diff = useMemo(
    () => diffAssignments(all.filter((x) => x.versionId === a), all.filter((x) => x.versionId === b), board.layout),
    [all, a, b, board.layout],
  );
  const opt = versions.map((v) => <option key={v.id} value={v.id}>v{v.number}, {STATUS[v.status]}</option>);
  return (
    <Dialog title="Primerjava različic" onClose={onClose} wide>
      <div className="row">
        <label htmlFor="sch-cmp-a">Starejša</label><select id="sch-cmp-a" className="small" value={a} onChange={(e) => setA(e.target.value)}>{opt}</select>
        <label htmlFor="sch-cmp-b">Novejša</label><select id="sch-cmp-b" className="small" value={b} onChange={(e) => setB(e.target.value)}>{opt}</select>
        <span className="badge">{diff.length} spremenjenih celic</span>
      </div>
      {a === b && <p className="note">Izberi dve različni različici.</p>}
      {a !== b && diff.length === 0 && <p className="ok">Različici sta enaki.</p>}
      {diff.length > 0 && (
        <div className="sch-scroll">
          <table className="plain sch-diff">
            <thead><tr><th>Datum</th><th>{board.layout === 'people' ? 'Oseba' : 'Delovišče'}</th><th>Prej</th><th>Zdaj</th><th /></tr></thead>
            <tbody>
              {diff.map((d) => (
                <tr key={`${d.rowId}|${d.colId}`}>
                  <td>{formatDate(d.date)}</td>
                  <td>{board.layout === 'people' ? names.get(d.rowId) ?? d.rowId : postLabel(d.colId)}</td>
                  <td>{label(d.before)}</td>
                  <td><b>{label(d.after)}</b></td>
                  <td><button type="button" className="small" onClick={() => onJump(d.rowId, d.colId)}>Pokaži</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
