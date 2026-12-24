// Schedule editor page: month / unit / version pickers, version workflow and the grid of the chosen unit.
import { useWishRows } from '@/modules/wishes/validWishes';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable, audit } from '@/data/db';
import { coverage } from '@/domain/coverage';
import { proposalDates, proposeSchedule, type Proposal } from '@/domain/autoSchedule';
import { describeWish, unmetWishes, type UnmetWish, wishConflict, wishesForPerson } from '@/domain/scheduleWishes';
import { wishEntries, type WishEntriesResult } from '@/domain/wishEntries';
import { scheduleTargets } from '@/domain/scheduleTargets';
import { shiftTypeMap } from '@/domain/shiftTypes';
import { LEAVE_BLOCK_SHORT, leaveBlock } from '@/domain/leaveDays';
import { addDays, addMonths, formatDate, formatMonth, monthDates } from '@/domain/dates';
import { checkRules } from '@/domain/rules';
import {
  BOARDS, type Board, type BoardId, boardPersons, canEditBoard, diffAssignments, latestPublished, latestVersion,
} from '@/domain/schedule';
import { crossUnitConflicts, uniqueAssignments, type UnitAssignment } from '@/domain/scheduleConflicts';
import type { Assignment, ScheduleVersion } from '@/domain/types';
import { emptyStack, pushChange, redo, undo, type UndoStack } from '@/domain/undoStack';
import {
  applyBatch, buildBatch, buildLockBatch, createDraft, deleteDraft, publishVersion, schedulePublish, setVersionStatus, type Batch, type CellEdit,
} from './editor';
import { JointView } from './JointView';
import { PeopleGrid } from './PeopleGrid';
import { PersonPanel } from './PersonPanel';
import { PostsGrid } from './PostsGrid';
import { AdminTextDialog } from './AdminTextDialog';
import { Dialog, GroupFilter, groupOfCategory, inGroup, type PersonGroup } from './shared';
import { today } from './today';
import { parsePlannedTime, shareLinks, shareMessage } from '@/domain/publishShare';
import { appLink } from '@/ui/ShareButton';
import { isRostered } from '@/domain/persons';
import { canSeeBalance } from '@/domain/permissions';

/** "v1 (prvotni, objavljen)": the first version is the initial schedule, later ones are changes to compare against it. */
const verLabel = (v: ScheduleVersion) => `v${v.number}${v.number === 1 ? ' (prvotni)' : ''}, ${STATUS[v.status]}`;
const STATUS = { draft: 'osnutek', review: 'v pregledu', published: 'objavljen' } as const;
type View = BoardId | 'ALL';
interface WishHit { index: number; personId: string; date: string; value: string | null; hard: boolean; wish: string }
type DialogKind = null | 'share' | 'wish' | 'wishes' | 'new' | 'publish' | 'compare' | 'delete' | 'clear' | 'past' | 'auto' | 'names' | 'text';
interface Toast { text: string; tone: 'err' | 'info'; n: number }

export function SchedulePage() {
  const { account, person, isAdmin, hasRole } = useSession();
  // The head is notified when a draft goes to review (editor.ts), so they may read versions in review.
  const reviewer = hasRole('head');
  const me = person?.id ?? 'unknown';
  const persons = useTable('persons');
  const versions = useTable('versions');
  const swapRows = useTable('swaps');
  // Days in a person's row that belong to an open swap (red in the grid).
  const openSwapDates = new Map<string, Set<string>>();
  for (const w of swapRows) {
    if (w.status !== 'waiting_counterpart' && w.status !== 'waiting_admin') continue;
    const add = (id: string | undefined, d: string | undefined) => { if (id && d) { const st = openSwapDates.get(id) ?? new Set<string>(); st.add(d); openSwapDates.set(id, st); } };
    add(w.requesterId, w.fromDate); add(w.counterpartId, w.toDate ?? w.fromDate);
    if (w.type === 'swap') { add(w.requesterId, w.toDate); add(w.counterpartId, w.fromDate); }
  }
  const all = useTable('assignments');
  const posts = useTable('posts');
  const types = useTable('shiftTypes');
  const periods = useTable('periods');
  const wishesT = useWishRows();
  const standingT = useTable('standingWishes');
  const submissionsT = useTable('wishSubmissions');
  const rulesT = useTable('coverageRules');
  const holidaysT = useTable('holidays');
  const adjustmentsT = useTable('timeAdjustments');

  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [view, setView] = useState<View>('EZB');
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [stacks, setStacks] = useState<Record<string, UndoStack<Batch>>>({});
  const [extra, setExtra] = useState<Record<string, string[]>>({});
  const [dialog, setDialog] = useState<DialogKind>(null);
  // On a phone the grid comes first: the tool rows are folded away until asked for (always open on wide screens).
  const [toolsOpen, setToolsOpen] = useState(() => typeof matchMedia !== 'function' || matchMedia('(min-width: 721px)').matches);
  const [wishAsk, setWishAsk] = useState<{ edits: CellEdit[]; hits: WishHit[] } | null>(null);
  const [panel, setPanel] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [week, setWeek] = useState<number | null>(null);
  const [dayPick, setDayPick] = useState<string | null>(null);
  const [pastAck, setPastAck] = useState<Record<string, boolean>>({});
  const pending = useRef<(() => void) | null>(null);
  const [proposal, setProposal] = useState<(Proposal & { who: string[]; elsewhere: string[]; fromWishes: number; occupied: WishEntriesResult['occupied'] }) | null>(null);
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
  // Weeks (Monday to Sunday) of the month, for the week view.
  const weeks = useMemo(() => {
    const out: string[][] = [];
    for (const d of dates) {
      const wd = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
      if (wd === 0 || !out.length) out.push([]);
      out[out.length - 1].push(d);
    }
    return out;
  }, [dates]);
  const weekIdx = week === null ? null : Math.min(week, weeks.length - 1);
  const day = dayPick === null ? null : dates.includes(dayPick) ? dayPick : dates[0];
  const viewDates = day !== null ? [day] : weekIdx === null ? dates : weeks[weekIdx];
  const isPast = month < today().slice(0, 7);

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
  const oddLeave = useMemo(() => assignments.filter((a) => a.code === 'LD' && !!leaveBlock(a.date, holidaysT)), [assignments, holidaysT]);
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

  /** Past months stay editable, but the first change asks for a confirmation: it changes closed statistics. */
  const guarded = (fn: () => void) => {
    if (isPast && !pastAck[key]) { pending.current = fn; setDialog('past'); return; }
    fn();
  };
  /** A day with a wish is protected: a change that goes against it needs a confirmation naming the person, day and wish. */
  const againstWishes = (edits: CellEdit[]): WishHit[] => {
    if (!board || board.layout !== 'people' || !version) return [];
    const tmap = shiftTypeMap(types);
    const current = new Map(assignments.map((a) => [`${a.personId}|${a.date}`, a]));
    const byPerson = new Map<string, ReturnType<typeof wishesForPerson>>();
    const out: WishHit[] = [];
    edits.forEach((e, index) => {
      const before = current.get(`${e.rowId}|${e.colId}`);
      if ((before?.code ?? null) === e.value || before?.locked) return;
      if (!byPerson.has(e.rowId)) byPerson.set(e.rowId, wishesForPerson(e.rowId, dates, wishesT, standingT, { notes: false }));
      const list = byPerson.get(e.rowId)!.get(e.colId);
      const hit = wishConflict(list, e.value === null ? undefined : tmap.get(e.value), before ? tmap.get(before.code) : undefined);
      // Already confirmed for this cell and still against the wish: the mark stays, no second question.
      if (!hit) return;
      if (before?.wishOverride && e.value !== null) { edits[index] = { ...e, wishOverride: before.wishOverride }; return; }
      out.push({ index, personId: e.rowId, date: e.colId, value: e.value, hard: hit.hard, wish: (list ?? []).map(describeWish).join('; ') });
    });
    return out;
  };
  const onEdit = (input: CellEdit[]) => guarded(() => {
    // Leave is never entered on a weekend or holiday (decision 24. 12. 2026); removing an old one is always allowed.
    const blocked = board?.layout === 'people' ? input.filter((e) => e.value === 'LD' && leaveBlock(e.colId, holidaysT)) : [];
    if (blocked.length) {
      notify(`${LEAVE_BLOCK_SHORT} Preskočeno: ${blocked.length === 1 ? '1 celica' : `${blocked.length} celic`}.`, 'err');
      input = input.filter((e) => !blocked.includes(e));
      if (!input.length) return;
    }
    const edits = [...input];
    const hits = againstWishes(edits);
    if (!hits.length) { doEdit(edits); return; }
    setWishAsk({ edits, hits });
    setDialog('wish');
  });
  const confirmWish = (mode: 'all' | 'fitting') => {
    if (!wishAsk) return;
    const hit = new Set(wishAsk.hits.map((h) => h.index));
    const stamp = { by: me, at: new Date().toISOString() };
    const edits = mode === 'all' ? wishAsk.edits.map((e, i) => (hit.has(i) ? { ...e, wishOverride: stamp } : e)) : wishAsk.edits.filter((_e, i) => !hit.has(i));
    setWishAsk(null); setDialog(null);
    doEdit(edits);
    if (mode === 'all') notify(`Vpisano mimo ${hit.size === 1 ? 'želje' : `želja (${hit.size})`}. Celica ostane označena.`);
  };
  const doEdit = (edits: CellEdit[]) => {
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
  const onLock = (cells: { rowId: string; colId: string }[]) => guarded(() => doLock(cells));
  const doLock = (cells: { rowId: string; colId: string }[]) => {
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
  const clearAll = () => {
    if (!board) return;
    const edits: CellEdit[] = assignments.map((a) => (board.layout === 'posts' ? { rowId: a.date, colId: a.post ?? '', value: null } : { rowId: a.personId, colId: a.date, value: null }));
    setDialog(null);
    onEdit(edits);
    notify(`Urnik je izpraznjen (${edits.length} vpisov). Razveljavi z Ctrl + Z.`);
  };
  // Candidates of the proposal: rostered specialists and residents of this unit, not guests.
  const candidates = useMemo(() => {
    const fit = persons.filter((p) => isRostered(p) && board && p.units.some((u) => board.units.includes(u)) && (p.category === 'specialist' || p.category === 'specializant'));
    // Prefer the people who worked on this board last month (the active rota); everyone fitting when there is nothing to go by.
    const prev = board ? latestPublished(versions, addMonths(month, -1), board.unit) : undefined;
    const active = prev ? new Set(all.filter((a) => a.versionId === prev.id).map((a) => a.personId)) : new Set<string>();
    const rota = fit.filter((p) => active.has(p.id));
    return rota.length >= 6 ? rota : fit;
  }, [persons, board, versions, all, month]);
  /** Absences asked for in submitted wishes (leave, sick leave, education, use of hours) that are not in the schedule yet. */
  const absencesFromWishes = (): WishEntriesResult => {
    if (!board) return { entries: [], occupied: [], notSubmitted: [] };
    const fit = persons.filter((p) => isRostered(p) && p.units.some((u) => board.units.includes(u)));
    const wishes = new Map(fit.map((p) => [p.id, wishesForPerson(p.id, dates, wishesT, standingT, { notes: false })]));
    const existing = [...assignments, ...others.filter((o) => o.date.startsWith(month))].map((a) => ({ personId: a.personId, date: a.date, code: a.code }));
    return wishEntries({ month, wishes, submissions: submissionsT, existing, holidays: holidaysT });
  };
  const [wishPlan, setWishPlan] = useState<WishEntriesResult | null>(null);
  const openWishes = () => { setWishPlan(absencesFromWishes()); setDialog('wishes'); };
  const applyWishes = () => {
    if (!wishPlan) return;
    const who = [...new Set(wishPlan.entries.map((e) => e.personId))];
    setDialog(null);
    onEdit(wishPlan.entries.map((e) => ({ rowId: e.personId, colId: e.date, value: e.code })));
    setExtra((x) => ({ ...x, [key]: [...new Set([...(x[key] ?? []), ...who])] }));
    notify(`Iz želja vpisanih ${wishPlan.entries.length} dni odsotnosti. Razveljavi z Ctrl + Z.`);
  };
  const makeProposal = () => {
    if (!board || board.layout !== 'people') return;
    const wishes = new Map(candidates.map((p) => [p.id, wishesForPerson(p.id, dates, wishesT, standingT, { notes: false })]));
    // Step 1: every absence from the submitted wishes goes in first, so it counts in the balance and blocks the day.
    const fromWishes = absencesFromWishes();
    const existing = [...assignments.map((a) => ({ personId: a.personId, date: a.date, code: a.code })), ...others.filter((o) => o.date.startsWith(month)).map((o) => ({ personId: o.personId, date: o.date, code: o.code })), ...fromWishes.entries];
    const wanted = new Map(submissionsT.filter((s) => s.month === month && (s.wantedShiftsMin != null || s.wantedShiftsMax != null)).map((s) => [s.personId, { min: s.wantedShiftsMin, max: s.wantedShiftsMax }]));
    // Everybody as close to a balance of 0 as possible; who also works elsewhere keeps the usual number of shifts here.
    const past = new Set([1, 2, 3].map((k) => latestPublished(versions, addMonths(month, -k), board.unit)?.id).filter(Boolean));
    const aims = scheduleTargets({ month, people: candidates, history: all.filter((a) => past.has(a.versionId)), existing, types, holidays: holidaysT, elsewhere: adjustmentsT, wanted });
    const targets = new Map(aims.map((t) => [t.personId, t.entries]));
    // The last days of the previous month (rest after a night on the 1st, runs across the boundary).
    const prevMonth = addMonths(month, -1);
    const prevIds = new Set([...new Set(versions.filter((v) => v.month === prevMonth).map((v) => v.unit))].map((u) => latestPublished(versions, prevMonth, u)?.id).filter(Boolean));
    const before = all.filter((a) => prevIds.has(a.versionId) && a.date >= addDays(`${month}-01`, -6)).map((a) => ({ personId: a.personId, date: a.date, code: a.code }));
    const res = proposeSchedule({ before, month, dates: proposalDates(dates, today()), people: candidates, existing, wishes, types, targets, topUp: { groups: ['BD'], extraPerDay: 2, only: new Set(aims.filter((t) => t.basis === 'balance').map((t) => t.personId)) }, rules: rulesT, holidays: holidaysT, groups: board.coverageGroups.filter((g) => g === 'BD' || g === 'BN' || g === 'PA1D' || g === 'PA2D' || g === 'PAN'), unit: board.unit });
    const edits = [...fromWishes.entries.map((e) => ({ rowId: e.personId, colId: e.date, value: e.code })), ...res.edits];
    setProposal({ ...res, edits, fromWishes: fromWishes.entries.length, occupied: fromWishes.occupied, who: [...new Set(edits.map((e) => e.rowId))], elsewhere: aims.filter((t) => t.basis === 'history').map((t) => t.personId) });
    setDialog('auto');
  };
  const applyProposal = () => {
    if (!proposal || !board) return;
    const who = proposal.who;
    setDialog(null);
    onEdit(proposal.edits.map((e) => ({ rowId: e.rowId, colId: e.colId, value: e.value })));
    setExtra((x) => ({ ...x, [key]: [...new Set([...(x[key] ?? []), ...who])] }));
    notify(`Predlog uveljavljen: ${proposal.edits.length} vpisov. Razveljavi z Ctrl + Z.`);
  };
  const nameIssues = useMemo(() => {
    const known = new Set(persons.map((p) => p.id));
    const orphans = [...new Set(all.filter((a) => !known.has(a.personId)).map((a) => a.personId))];
    const norm = (n: string) => n.toLowerCase().replace(/\b(doc|asist|prof|dr|mag)\.?\b/g, '').split(/[^\p{L}]+/u).filter(Boolean).sort().join(' ');
    const by = new Map<string, string[]>();
    for (const p of persons) by.set(norm(p.displayName), [...(by.get(norm(p.displayName)) ?? []), p.displayName]);
    const dupes = [...by.values()].filter((v) => v.length > 1);
    return { orphans, dupes, total: persons.length };
  }, [persons, all]);
  const valueLabel = useCallback(
    (v: string | null) => (v === null ? 'prazno' : board?.layout === 'posts' ? nameOf.get(v) ?? v : v),
    [board, nameOf],
  );
  const showWishes = canEdit || reviewer;
  const gridProps = board && version ? {
    board, month, dates: board?.layout === 'people' ? viewDates : dates, assignments, others, editable, canUndo: stack.past.length > 0, canRedo: stack.future.length > 0,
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
                  {visible.map((v) => <option key={v.id} value={v.id}>{verLabel(v)}</option>)}
                </select>
              </>
            )}
            {version && <span className={`badge ${version.status === 'published' ? '' : 'red'}`}>{STATUS[version.status]}</span>}
            {version?.publishedAt && <span className="note">objavljeno {formatDate(version.publishedAt.slice(0, 10))}</span>}
            {version?.scheduledAt && version.status !== 'published' && (
              <span className="note">načrtovana objava: {new Date(version.scheduledAt).toLocaleString('sl-SI')}{canEdit && <> <button type="button" className="small" onClick={() => { schedulePublish(version, null, me); notify('Načrtovana objava je preklicana.'); }}>Prekliči</button></>}</span>
            )}
            {!canEdit && <span className="note">Samo za branje (objavljene različice).</span>}
            {canEdit && version && !isLatest && <span className="note">Starejša različica, samo za branje.</span>}
          </div>
          {canEdit && (
            <details className="sch-more" open={toolsOpen} onToggle={(e) => setToolsOpen(e.currentTarget.open)}>
            <summary>Orodja urnika</summary>
            <div className="row">
              {version && version.status === 'draft' && isLatest && <button type="button" className="small" onClick={() => { setVersionStatus(version, 'review', me); notify('Osnutek je poslan v pregled.'); }}>Pošlji v pregled</button>}
              {version && version.status === 'review' && isLatest && <button type="button" className="small" onClick={() => { setVersionStatus(version, 'draft', me); notify('Vrnjeno v osnutek.'); }}>Vrni v osnutek</button>}
              {version && version.status !== 'published' && isLatest && <button type="button" className="small pri" onClick={() => setDialog('publish')}>Objavi</button>}
              {version?.status === 'published' && <button type="button" className="small" onClick={() => setDialog('share')}>Deli urnik</button>}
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
            </details>
          )}
        </div>
      )}
      {board && version?.status === 'published' && editable && (
        <p className="note">Objavljeno. Prva sprememba ustvari podrazličico v{version.number + 1}; objavljena v{version.number} ostane takšna, kot je, dokler ne objaviš popravka.</p>
      )}
      {board && version && version.status !== 'published' && published && (
        <p className="note">Zaposleni trenutno vidijo objavljeno v{published.number}. Ta različica (v{version.number}) jo zamenja ob objavi.</p>
      )}

      {board && version && (
        <div className="sch-tools">
          {isPast && <p className="sch-past" role="note"><b>Mesec je zaključen.</b> Urnik lahko popraviš (npr. menjava), vendar to spremeni statistiko in saldo ur za pretekli mesec; pred prvo spremembo te vprašam za potrditev.</p>}
          <details className="sch-more" open={toolsOpen} onToggle={(e) => setToolsOpen(e.currentTarget.open)}>
          <summary>Orodja pogleda in vnosa</summary>
          <div className="row sch-toolrow">
            {board.layout === 'people' && (
              <div className="seg" role="group" aria-label="Obseg prikaza">
                <button type="button" className={weekIdx === null && day === null ? 'active' : ''} aria-pressed={weekIdx === null && day === null} onClick={() => { setWeek(null); setDayPick(null); }}>Mesec</button>
                <button type="button" className={weekIdx !== null && day === null ? 'active' : ''} aria-pressed={weekIdx !== null && day === null} onClick={() => { setDayPick(null); setWeek(weekIdx ?? Math.max(0, weeks.findIndex((w) => w.includes(today())))); }}>Teden</button>
                <button type="button" className={day !== null ? 'active' : ''} aria-pressed={day !== null} onClick={() => setDayPick(dates.includes(today()) ? today() : dates[0])}>Dan</button>
              </div>
            )}
            {day !== null && (
              <span className="row sch-weeknav">
                <button type="button" className="small" onClick={() => setDayPick(dates[Math.max(0, dates.indexOf(day) - 1)])} disabled={day === dates[0]} aria-label="Prejšnji dan">‹</button>
                <b>{formatDate(day)}</b>
                <button type="button" className="small" onClick={() => setDayPick(dates[Math.min(dates.length - 1, dates.indexOf(day) + 1)])} disabled={day === dates[dates.length - 1]} aria-label="Naslednji dan">›</button>
              </span>
            )}
            {weekIdx !== null && day === null && (
              <span className="row sch-weeknav">
                <button type="button" className="small" onClick={() => setWeek(Math.max(0, weekIdx - 1))} disabled={weekIdx === 0} aria-label="Prejšnji teden">‹</button>
                <b>{formatDate(weeks[weekIdx][0])} – {formatDate(weeks[weekIdx][weeks[weekIdx].length - 1])}</b>
                <button type="button" className="small" onClick={() => setWeek(Math.min(weeks.length - 1, weekIdx + 1))} disabled={weekIdx >= weeks.length - 1} aria-label="Naslednji teden">›</button>
              </span>
            )}
            {editable && board.layout === 'people' && <button type="button" className="small" onClick={openWishes} title="Vpiše dopust, bolniško, izobraževanje in koriščenje ur iz oddanih želja v prazne celice">Vpiši želje</button>}
            {editable && board.layout === 'people' && <button type="button" className="small" onClick={makeProposal} title="Samodejno zapolni prazne celice glede na pokritost, želje, dopuste in pravila počitka">✨ Predlog po željah</button>}
            {editable && board.layout === 'people' && <button type="button" className="small" onClick={() => setDialog('text')} title="Opiši z besedami, kaj naj se vpiše, npr. dopust od 24. do konca meseca">✦ Napiši v urnik</button>}
            {editable && assignments.length > 0 && <button type="button" className="small" onClick={() => setDialog('clear')}>Izprazni urnik</button>}
            {canEdit && <button type="button" className="small" onClick={() => setDialog('names')} title="Preveri, ali se imena v urniku ujemajo z osebami v bazi">Preveri imena</button>}
          </div>
          </details>
        </div>
      )}
      {view === 'ALL' && <JointView month={month} dates={dates} canEdit={canEditFn} onPerson={setPanel} />}
      {board && !version && (
        <div className="placeholder">
          <p><b>{canEdit ? 'Za ta mesec še ni urnika.' : 'Urnik za ta mesec še ni objavljen.'}</b></p>
          {canEdit && <button type="button" className="pri" onClick={() => setDialog('new')}>Nov osnutek</button>}
        </div>
      )}
      {gridProps && board!.layout === 'people' && editable && oddLeave.length > 0 && (
        <p className="wi-banner" role="status">
          Pozor: dopust je vpisan na soboto, nedeljo ali praznik ({oddLeave.slice(0, 6).map((a) => `${nameOf.get(a.personId) ?? a.personId} ${formatDate(a.date)}`).join('; ')}{oddLeave.length > 6 ? ' …' : ''}). Ostane, kot je, in se všteje; odstranite ga lahko ročno.{' '}
          <button type="button" className="small" onClick={() => onEdit(oddLeave.map((a) => ({ rowId: a.personId, colId: a.date, value: null })))}>Odstrani te vpise</button>
        </p>
      )}
      {gridProps && board!.layout === 'people' && <><GroupFilter value={group} onChange={setGroupPick} counts={groupCounts} /><PeopleGrid {...gridProps} monthDates={dates} persons={shownPersons} showWishes={showWishes} /></>}
      {gridProps && board!.layout === 'posts' && <PostsGrid {...gridProps} persons={postPersons} />}

      {panel && (
        <PersonPanel personId={panel} month={month} assignments={view === 'ALL' ? [] : assignments}
          versionLabel={version && view !== 'ALL' ? `${board!.id} v${version.number} (${STATUS[version.status]})` : 'skupni pogled'}
          showWishes={isAdmin || canEdit || reviewer || panel === person?.id} canEditNote={isAdmin} isAdmin={isAdmin} showBalance={canSeeBalance(isAdmin, person?.id, panel)} onClose={() => setPanel(null)} />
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
          onPublish={(ackNote, plannedAt) => {
            if (ackNote) audit(me, 'schedule.published_with_violations', `${version.unit} ${version.month} v${version.number}: ${ackNote}`);
            if (plannedAt) {
              schedulePublish(version, plannedAt, me);
              setDialog(null);
              notify(`Objava je načrtovana za ${new Date(plannedAt).toLocaleString('sl-SI')}. Izvede strežnik, do 5 minut po izbranem času.`);
              return;
            }
            const res = publishVersion(version, board, rowPersons, valueLabel, me);
            setDialog('share');
            notify(`Objavljeno: v${version.number}. Obveščenih ${res.notified} oseb${res.changes ? `, sprememb v dnevniku: ${res.changes}` : ''}.`);
          }} />
      )}
      {dialog === 'share' && board && version && (
        <ShareDialog text={shareMessage({ boardLabel: board.label, month: version.month, number: version.number, updated: version.number > 1, link: appLink('moj-urnik') })} onClose={() => setDialog(null)} />
      )}
      {dialog === 'compare' && board && (
        <CompareDialog board={board} versions={visible} current={version} all={all} label={valueLabel} names={nameOf}
          postLabel={(id) => posts.find((p) => p.id === id)?.label ?? id} onClose={() => setDialog(null)}
          onJump={(rowId, colId) => { setDialog(null); setFocus({ rowId, colId, n: Date.now() }); }} />
      )}
      {dialog === 'wish' && wishAsk && (
        <Dialog title={wishAsk.hits.length === 1 ? 'Sprememba je mimo želje' : `Spremembe so mimo želja (${wishAsk.hits.length})`} onClose={() => { setWishAsk(null); setDialog(null); }}>
          <p>{wishAsk.hits.length === 1 ? 'Zaposleni je ta dan označil v željah.' : 'Zaposleni so te dni označili v željah.'} Si prepričan(a), da želiš spremembo?</p>
          <ul className="sch-wishask">
            {wishAsk.hits.slice(0, 12).map((h) => (
              <li key={h.index}><b>{nameOf.get(h.personId) ?? h.personId}</b>, {formatDate(h.date)}: {h.value === null ? 'odstraniš izmeno' : <>vpisuješ <b>{h.value}</b></>}
                <div className="note">Želja: {h.wish}{h.hard ? '' : ' (mehka želja)'}</div></li>
            ))}
            {wishAsk.hits.length > 12 && <li className="note">in še {wishAsk.hits.length - 12} drugih</li>}
          </ul>
          <p className="note">Po potrditvi ostane celica označena z znakom »mimo želje«, v pregledu pa piše, kdo je to potrdil.</p>
          <div className="row">
            <button type="button" className="pri" onClick={() => confirmWish('all')}>Da, vpiši mimo želje</button>
            {wishAsk.edits.length > wishAsk.hits.length && <button type="button" onClick={() => confirmWish('fitting')}>Vpiši samo skladne ({wishAsk.edits.length - wishAsk.hits.length})</button>}
            <button type="button" onClick={() => { setWishAsk(null); setDialog(null); }}>Prekliči</button>
          </div>
        </Dialog>
      )}
      {dialog === 'past' && (
        <Dialog title="Mesec je zaključen" onClose={() => { pending.current = null; setDialog(null); }}>
          <p><b>{formatMonth(month)}</b> je že mimo. Če urnik spremeniš, se spremenijo tudi statistika, saldo ur in dopusti zaposlenih za ta mesec.</p>
          <p className="note">Menjave in popravki so dovoljeni (npr. izmena, ki je bila v resnici zamenjana). Objavljena različica ostane nespremenjena, popravek gre v novo podrazličico.</p>
          <div className="row">
            <button type="button" className="pri" onClick={() => { const fn = pending.current; pending.current = null; setPastAck((a) => ({ ...a, [key]: true })); setDialog(null); fn?.(); }}>Razumem, uredi</button>
            <button type="button" onClick={() => { pending.current = null; setDialog(null); }}>Prekliči</button>
          </div>
        </Dialog>
      )}
      {dialog === 'text' && board && editable && (
        <AdminTextDialog month={month} persons={persons.filter((p) => isRostered(p) && p.active)} assignments={assignments} types={types}
          holidays={holidaysT} onClose={() => setDialog(null)}
          onApply={(edits, ids) => {
            setDialog(null);
            setExtra((x) => ({ ...x, [key]: [...new Set([...(x[key] ?? []), ...ids])] }));
            onEdit(edits);
            notify(`Vpisanih celic: ${edits.length}. Razveljavi z Ctrl + Z.`);
          }} />
      )}
      {dialog === 'clear' && board && (
        <Dialog title="Izprazni urnik" onClose={() => setDialog(null)}>
          <p>Izpraznim vse vpise ({assignments.length}) v {board.label}, {formatMonth(month)}? Zaklenjene celice ostanejo. Spremembo lahko razveljaviš z Ctrl + Z.</p>
          <div className="row">
            <button type="button" className="pri" onClick={clearAll}>Izprazni vse</button>
            <button type="button" onClick={() => setDialog(null)}>Prekliči</button>
          </div>
        </Dialog>
      )}
      {dialog === 'auto' && proposal && board && (
        <Dialog title="Predlog urnika po željah" onClose={() => setDialog(null)} wide>
          <p>Predlog zapolni samo <b>prazne</b> celice ({proposal.edits.length} vpisov, {proposal.who.length} oseb). Obstoječi vpisi in zaklenjene celice ostanejo.</p>
          <ol className="sch-steps">
            <li><b>Oddane želje:</b> {proposal.fromWishes > 0 ? `vpiše ${proposal.fromWishes} dni odsotnosti (dopust, bolniška, izobraževanje, koriščenje ur)` : 'ni novih odsotnosti za vpis'}. Na dan z obvezno željo (ne morem, ne dnevne, ne nočne, odsotnost) oseba ne dobi izmene.</li>
            <li><b>Obvezna zasedenost</b> iz Nastavitev (npr. BN, BD), nato <b>priporočena</b>, če so ljudje še prosti. Počitek po nočni in največ 4 izmene zapored veljata vedno.</li>
            <li><b>Saldo:</b> dodatne dnevne izmene tistim, ki so še pod obvezo, da vsak konča čim bliže saldu 0.</li>
          </ol>
          <p className="note">Ni umetne inteligence: pravila so fiksna in rezultat je ob istih podatkih vedno enak.</p>
          {proposal.occupied.length > 0 && <p className="red">Pri {proposal.occupied.length} dneh je v željah odsotnost, v urniku pa že piše nekaj drugega. Teh celic predlog ne spremeni: {proposal.occupied.slice(0, 6).map((o) => `${nameOf.get(o.personId) ?? o.personId} ${formatDate(o.date)} (${o.has}, želja ${o.code})`).join('; ')}{proposal.occupied.length > 6 ? ' …' : ''}</p>}
          {proposal.gaps.length === 0 ? <p className="ok">Zasedenost je izpolnjena za vse dni.</p> : (
            <>
              {proposal.gaps.some((g) => g.level === 'required') && <p className="red"><b>Obvezna zasedenost ni izpolnjena na {proposal.gaps.filter((g) => g.level === 'required').length} mestih.</b> Želje imajo prednost, zato ta mesta ostanejo prazna in jih moraš rešiti ročno:</p>}
              <ul className="sch-checklist">{proposal.gaps.filter((g) => g.level === 'required').slice(0, 12).map((g) => <li key={`${g.date}${g.group}`} className="red">{formatDate(g.date)}: {g.group}, manjka {g.missing}{g.why ? ` (${g.why})` : ''}</li>)}{proposal.gaps.filter((g) => g.level === 'required').length > 12 && <li>… in še {proposal.gaps.filter((g) => g.level === 'required').length - 12}</li>}</ul>
              {proposal.gaps.some((g) => g.level === 'recommended') && <p className="note">Priporočena zasedenost ni dosežena na {proposal.gaps.filter((g) => g.level === 'recommended').length} mestih: {proposal.gaps.filter((g) => g.level === 'recommended').slice(0, 8).map((g) => `${formatDate(g.date)} ${g.group} (−${g.missing})`).join(', ')}{proposal.gaps.filter((g) => g.level === 'recommended').length > 8 ? ' …' : ''}</p>}
            </>
          )}
          {proposal.elsewhere.length > 0 && <p className="note">Pri {proposal.elsewhere.length} osebah (označene z *) je cilj povprečje zadnjih treh mesecev, ne saldo 0: na tem urniku so vsak mesec daleč pod obvezo, ker delajo tudi drugje, teh ur pa v aplikaciji še ni. Ko pri osebi (klik na ime) vpišeš »Ure drugje ta mesec«, predlog tudi zanjo računa na saldo 0.</p>}
          <div className="sch-scroll" style={{ maxHeight: '34vh', overflow: 'auto' }}><table className="plain"><thead><tr><th>Oseba</th><th>Vpisov</th><th>Cilj</th></tr></thead>
            <tbody>{proposal.load.filter((l) => l.entries > 0).sort((a, b) => nameOf.get(a.personId)!.localeCompare(nameOf.get(b.personId)!, 'sl')).map((l) => <tr key={l.personId}><td>{nameOf.get(l.personId)}{proposal.elsewhere.includes(l.personId) ? ' *' : ''}</td><td>{l.entries}</td><td>{l.target}</td></tr>)}</tbody></table></div>
          <div className="row">
            <button type="button" className="pri" onClick={applyProposal} disabled={proposal.edits.length === 0}>Uporabi predlog</button>
            <button type="button" onClick={() => setDialog(null)}>Prekliči</button>
          </div>
        </Dialog>
      )}
      {dialog === 'wishes' && wishPlan && (
        <Dialog title="Vpiši oddane želje v urnik" onClose={() => setDialog(null)}>
          <p>V prazne celice se vpišejo odsotnosti iz <b>oddanih</b> želja za {formatMonth(month)}: dopust (LD), bolniška (BS), izobraževanje (SI) in koriščenje ur (KU), samo na delovne dni. Želje »ne morem«, »ne dnevne« in »ne nočne« ostanejo oznake v celicah, upošteva jih predlog.</p>
          {wishPlan.entries.length === 0 ? <p className="note">Ni odsotnosti, ki je še ne bi bilo v urniku.</p> : (
            <ul className="sch-checklist">{[...new Set(wishPlan.entries.map((e) => e.personId))].sort((a, b) => (nameOf.get(a) ?? a).localeCompare(nameOf.get(b) ?? b, 'sl')).map((pid) => {
              const mine = wishPlan.entries.filter((e) => e.personId === pid);
              return <li key={pid}><b>{nameOf.get(pid) ?? pid}</b>: {[...new Set(mine.map((e) => e.code))].map((c) => `${mine.filter((e) => e.code === c).length}× ${c}`).join(', ')}</li>;
            })}</ul>
          )}
          {wishPlan.occupied.length > 0 && <p className="red">Pri {wishPlan.occupied.length} dneh je v urniku že nekaj drugega, zato ostanejo, kot so: {wishPlan.occupied.slice(0, 6).map((o) => `${nameOf.get(o.personId) ?? o.personId} ${formatDate(o.date)} (${o.has}, želja ${o.code})`).join('; ')}{wishPlan.occupied.length > 6 ? ' …' : ''}</p>}
          {wishPlan.notSubmitted.length > 0 && <p className="note">Brez oddaje ({wishPlan.notSubmitted.length}): {wishPlan.notSubmitted.map((id) => nameOf.get(id) ?? id).join(', ')}. Njihove neoddane želje se ne vpišejo.</p>}
          <div className="row">
            <button type="button" className="pri" onClick={applyWishes} disabled={wishPlan.entries.length === 0}>Vpiši {wishPlan.entries.length} dni</button>
            <button type="button" onClick={() => setDialog(null)}>Prekliči</button>
          </div>
        </Dialog>
      )}
      {dialog === 'names' && (
        <Dialog title="Imena v urniku in v bazi" onClose={() => setDialog(null)}>
          {nameIssues.orphans.length === 0 && nameIssues.dupes.length === 0
            ? <p className="ok">Vsa imena se ujemajo: vsak vpis v urnikih ima osebo v bazi ({nameIssues.total} oseb), podvojenih imen ni.</p>
            : <>
              {nameIssues.orphans.length > 0 && <><p className="red"><b>Vpisi brez osebe v bazi ({nameIssues.orphans.length}):</b></p><ul>{nameIssues.orphans.map((o) => <li key={o}>{o}</li>)}</ul></>}
              {nameIssues.dupes.length > 0 && <><p className="red"><b>Podobna imena (verjetno ista oseba):</b></p><ul>{nameIssues.dupes.map((d) => <li key={d.join()}>{d.join(' = ')}</li>)}</ul></>}
            </>}
          <div className="row"><button type="button" onClick={() => setDialog(null)}>Zapri</button></div>
        </Dialog>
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
  people: number; dates: string[]; onClose: () => void; onPublish: (ack: string | null, plannedAt: string | null) => void;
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
    const gaps = Object.values(cov).flat().filter((c) => !c.ok && c.level === 'required').length;
    const changes = previous ? diffAssignments(all.filter((a) => a.versionId === previous.id), assignments, board.layout).length : null;
    return { hard, gaps, changes };
  }, [assignments, others, types, rules, holidays, all, board, dates, previous, version.month]);
  const critical = check.hard > 0 || check.gaps > 0;
  const [ack, setAck] = useState(false);
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState('');
  const planned = later ? parsePlannedTime(when, Date.now()) : null;
  const periods = useTable('periods');
  const submissions = useTable('wishSubmissions');
  const collecting = periods.some((p) => p.month === version.month && p.status === 'collecting');
  const wishRows = useWishRows();
  const standing = useTable('standingWishes');
  const persons = useTable('persons');
  const unmet = useMemo(() => {
    if (board.layout !== 'people') return [];
    const ids = [...new Set(assignments.map((a) => a.personId))];
    const wishes = new Map(ids.map((id) => [id, wishesForPerson(id, dates, wishRows, standing, { notes: false })]));
    const list: (UnmetWish & { text: string })[] = unmetWishes({ dates, people: ids, wishes, entries: assignments, types }).map((u) => ({ ...u, text: u.message }));
    // A wish for a number of shifts in the month (from–to).
    for (const sub of submissions) {
      if (sub.month !== version.month || !ids.includes(sub.personId)) continue;
      const n = assignments.filter((a) => a.personId === sub.personId && types.find((t) => t.code === a.code)?.kind === 'shift').length;
      if (sub.wantedShiftsMin != null && n < sub.wantedShiftsMin) list.push({ personId: sub.personId, date: dates[0], type: 'WD', hard: false, code: undefined, message: '', text: `želi vsaj ${sub.wantedShiftsMin} izmen, dobil ${n}` });
      if (sub.wantedShiftsMax != null && n > sub.wantedShiftsMax) list.push({ personId: sub.personId, date: dates[0], type: 'WD', hard: false, code: undefined, message: '', text: `želi največ ${sub.wantedShiftsMax} izmen, dobil ${n}` });
    }
    return list;
  }, [board.layout, assignments, dates, wishRows, standing, types, submissions, version.month]);
  const nameOf = (id: string) => persons.find((x) => x.id === id)?.displayName ?? id;
  const missing = Math.max(0, people - new Set(submissions.filter((s) => s.month === version.month).map((s) => s.personId)).size);
  return (
    <Dialog title="Objava urnika" onClose={onClose}>
      <p><b>{board.label}, {formatMonth(version.month)}, v{version.number}</b></p>
      <ul className="sch-checklist">
        <li className={check.hard ? 'red' : 'ok'}>{check.hard ? `${check.hard} kršitev trdih pravil (počitek, dvojna zasedba, konflikt z drugo enoto)` : 'Ni kršitev trdih pravil'}</li>
        {board.coverageGroups.length > 0 && <li className={check.gaps ? 'red' : 'ok'}>{check.gaps ? `Pokritost ne ustreza pravilom: ${check.gaps} (skupina in dan)` : 'Pokritost ustreza pravilom'}</li>}
        <li>{assignments.length} vpisov, obvestilo dobi {people} oseb</li>
        {check.changes !== null && <li>Spremenjenih celic glede na objavljeno v{previous!.number}: {check.changes}. Vsaka gre v dnevnik sprememb.</li>}
      </ul>
      {unmet.length > 0 && (
        <div className="sch-unmet" role="note">
          <p><b>Neizpolnjene želje: {unmet.length}</b>{unmet.some((u) => u.hard) ? ` (od tega ${unmet.filter((u) => u.hard).length} obveznih)` : ''}. Objava je še vedno mogoča.</p>
          <ul>
            {unmet.slice(0, 12).map((u, i) => (
              <li key={i} className={u.hard ? 'red' : undefined}>{nameOf(u.personId)}, {formatDate(u.date)}: {u.text}</li>
            ))}
          </ul>
          {unmet.length > 12 && <p className="note">… in še {unmet.length - 12}</p>}
        </div>
      )}
      {collecting && (
        <p className="note sch-warn" role="note">
          Zbiranje želja za {formatMonth(version.month)} je še odprto{missing > 0 ? `, ${missing} oseb še ni oddalo` : ''}. Objava zbiranje zapre: želje za ta mesec se potem oddajajo samo še kot prošnja po roku.
        </p>
      )}
      {critical && (
        <label className="auth-check sch-ack">
          <input type="checkbox" name="publish-ack" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>Kršitve sem pregledal(a) in vseeno potrjujem objavo. Potrditev se zapiše v dnevnik.</span>
        </label>
      )}
      <p className="note">Ob objavi urnik vidijo vsi zaposleni, v aplikaciji pa dobijo obvestilo (potisno, če so ga vklopili). Nato lahko urnik deliš na Viber.</p>
      <fieldset className="sch-when">
        <legend className="sch-vh">Kdaj objaviti</legend>
        <label><input type="radio" name="publish-when" checked={!later} onChange={() => setLater(false)} /> Objavi zdaj</label>{' '}
        <label><input type="radio" name="publish-when" checked={later} onChange={() => setLater(true)} /> Objavi ob izbranem času</label>
        {later && (
          <div>
            <input type="datetime-local" name="publish-at" aria-label="Čas objave" value={when} onChange={(e) => setWhen(e.target.value)} />
            <p className="note">Strežnik objavi urnik in pošlje obvestila ob izbranem času (preverja vsakih 5 minut, zato lahko traja do 5 minut dlje). Aplikacije ni treba imeti odprte.</p>
          </div>
        )}
      </fieldset>
      <div className="row">
        <button type="button" className="pri" disabled={(critical && !ack) || (later && !planned)} onClick={() => onPublish(critical ? `kršitve pravil: ${check.hard}, vrzeli pokritosti: ${check.gaps}` : null, planned)}>{later ? `Načrtuj objavo v${version.number}` : `Objavi v${version.number}`}</button>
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
  const opt = versions.map((v) => <option key={v.id} value={v.id}>{verLabel(v)}</option>);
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

/** After publishing (or on demand): the message for colleagues, sent from the admin's own device. */
function ShareDialog({ text: initial, onClose }: { text: string; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const [copied, setCopied] = useState(false);
  const links = shareLinks(text);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); }
    catch { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    setCopied(true); setTimeout(() => setCopied(false), 2500);
  };
  return (
    <Dialog title="Deli urnik" onClose={onClose}>
      <p className="note">Aplikacija sama ne pošilja v Viber skupino: Viber tega ne dovoli brez plačljivega poslovnega računa. Pritisneš gumb, Viber se odpre z besedilom, ti pa izbereš skupino.</p>
      <label htmlFor="sch-share-text" className="note">Besedilo sporočila</label>
      <textarea id="sch-share-text" name="share-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%' }} />
      <div className="row">
        <a className="btn pri" href={links.viber}>Odpri v Viberju</a>
        <a className="btn" href={links.sms}>Sporočilo (SMS)</a>
        <a className="btn" href={links.whatsapp} target="_blank" rel="noreferrer">WhatsApp</a>
        <button type="button" onClick={() => { void copy(); }}>{copied ? 'Kopirano ✓' : 'Kopiraj'}</button>
        <button type="button" onClick={onClose}>Zapri</button>
      </div>
    </Dialog>
  );
}
