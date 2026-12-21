// The calendar editor of one person's wishes for one month. Used by "Moj mesec" (mode 'self': the person edits
// their own wishes, with submit / lock / unlock) and by the board (mode 'admin': the superadmin edits for someone).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/auth/session';
import { db, useTable } from '@/data/db';
import { formatDate, formatMonth, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import type { ISODate, Person, StandingWish, Wish, WishType, YearMonth } from '@/domain/types';
import { collectState, deadlineText, describeStanding, WISH_TYPES, wishEditRules, wishInfo } from '@/domain/wishes';
import {
  addStanding, adminSaved, findSubmission, patchSubmission, patchWish, removeAllWishes, removeWishes,
  requestChange, restoreWishes, setStandingException, setWishes, submit, unlock,
} from './actions';
import {
  CalendarLegend, CounterPanel, MonthSelect, SubmissionSummary, useCounter, usePersonMonth, WEEKDAYS_LONG, WishCalendar, wishText,
} from './parts';
import { formatDateTime, today } from './today';

export type EditorMode = 'self' | 'admin';

interface Props {
  person: Person;
  month: YearMonth;
  mode: EditorMode;
  onMonth?: (m: YearMonth) => void;
  /** Admin mode: close the editor (after saving or cancelling). */
  onClose?: () => void;
}

export function WishEditor(props: Props) {
  const { isAdmin, person: me, can } = useSession();
  // Privacy: only the superadmin may edit someone else's wishes (and only through the admin mode).
  if (props.mode === 'admin' && !(isAdmin && me && can('wishes.write', { ownerId: props.person.id, ownerUnits: props.person.units }))) {
    return <section><h2>Uredi želje</h2><p>Tuje želje lahko ureja samo admin urnika.</p></section>;
  }
  if (props.mode === 'self' && props.person.id !== me?.id) {
    return <section><h2>Moj mesec</h2><p>Svoje želje lahko ureja samo prijavljena oseba.</p></section>;
  }
  return <Editor {...props} actor={me!} />;
}

function Editor({ person, month, mode, onMonth, onClose, actor }: Props & { actor: Person }) {
  const admin = mode === 'admin';
  const periods = useTable('periods');
  const submissions = useTable('wishSubmissions');
  const standingAll = useTable('standingWishes');
  const period = periods.find((p) => p.month === month);
  const state = collectState(period, today());
  const submission = findSubmission(submissions, person.id, month);
  const { effective, standing, holidays } = usePersonMonth(person.id, month);
  const counter = useCounter(person, month, effective);
  const myStanding = useMemo(() => standingAll.filter((s) => s.personId === person.id), [standingAll, person.id]);

  const rules = wishEditRules(period, submission, today());
  const submitted = submission?.status === 'submitted';
  const away = !!submission?.awayWholeMonth;
  // The admin is not bound by the deadline or the lock; the person is.
  const editable = admin ? true : rules.canEdit;
  const manualCount = effective.filter((w) => w.source === 'manual').length;

  const [sel, setSel] = useState<Set<ISODate>>(new Set());
  const [current, setCurrent] = useState<ISODate | null>(null);
  const [extOpen, setExtOpen] = useState(false);
  const [ext, setExt] = useState({ from: '', to: '', label: '' });
  const [confirmAll, setConfirmAll] = useState(false);
  const [undo, setUndo] = useState<Wish[] | null>(null);
  const [flash, setFlash] = useState('');
  const [adminMsg, setAdminMsg] = useState('');
  // Admin mode: the wishes as they were when the editor opened (basis of the summary and of "Prekliči").
  const baseline = useRef<Wish[]>(db.list('wishes').filter((w) => w.personId === person.id && w.date.startsWith(month)));

  const dates = useMemo(() => [...sel].sort(), [sel]);
  const edited = () => { setUndo(null); setConfirmAll(false); setFlash(''); };
  const clearSel = () => { setSel(new Set()); setExtOpen(false); };

  const toggle = (d: ISODate) => setSel((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const addRange = (ds: ISODate[]) => setSel((s) => new Set([...s, ...ds.filter((d) => d.startsWith(month))]));

  // Escape anywhere clears the selection (a focused day handles it itself).
  useEffect(() => {
    if (!sel.size) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') clearSel(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [sel.size]);

  const addType = (type: WishType, extra?: { from?: string; to?: string; label?: string }) => {
    if (!editable || away || !dates.length) return;
    edited();
    setWishes(person.id, dates, { type, priority: wishInfo(type).defaultPriority, ...(type === 'EXT' ? extra : {}) });
    setFlash(`Dodano: ${type === 'EXT' && extra?.label ? extra.label : wishInfo(type).label}, ${dates.length === 1 ? '1 dan' : `${dates.length} dni`}.`);
    clearSel();
  };
  const clearDays = () => {
    if (!editable || !dates.length) return;
    edited();
    removeWishes(person.id, dates.filter((d) => effective.some((w) => w.date === d && w.source === 'manual')));
    // A day with only a standing suggestion: switch the suggestion off for that day.
    for (const sw of myStanding) {
      const hit = dates.filter((d) => standing.some((o) => o.date === d && o.standingId === sw.id && !o.cancelled)
        && !effective.some((w) => w.date === d && w.source === 'manual'));
      if (hit.length) setStandingException(sw.id, hit, true);
    }
    setFlash(`Želje so počiščene na izbranih dneh (${dates.length}).`);
    clearSel();
  };
  const removeAll = () => {
    const rows = removeAllWishes(person.id, month);
    setConfirmAll(false); setFlash(''); clearSel();
    setUndo(rows.length ? rows : null);
  };

  const statusBadge = submitted
    ? <span className="badge wi-ok">Oddano {submission?.submittedAt ? formatDateTime(submission.submittedAt) : ''}</span>
    : submission?.submittedAt
      ? <span className="badge red">Spremembe še niso oddane</span>
      : <span className="badge">{submission ? 'Osnutek' : 'Ni oddano'}</span>;

  const selDay = current ? effective.filter((w) => w.date === current) : [];
  const selManual = selDay.find((w) => w.source === 'manual');
  const selCancelled = current ? standing.filter((o) => o.date === current && o.cancelled) : [];
  const showPick = editable && !away && sel.size > 0;

  return (
    <section className={`wi-page ${showPick ? 'wi-has-pick' : ''}`}>
      <div className="row wi-head">
        <h2>{admin ? `Uredi želje: ${person.displayName}, ${formatMonth(month)}` : 'Moj mesec'}</h2>
        {!admin && onMonth && <MonthSelect month={month} onChange={onMonth} />}
      </div>
      <p className="row wi-status" role="status">
        <span>{person.displayName}</span>
        {period && state !== 'closed' && <span className={`badge ${state === 'open' ? '' : 'red'}`}>Rok {formatDate(period.wishDeadline)} · {deadlineText(today(), period.wishDeadline)}</span>}
        {state !== 'none' && state !== 'closed' && statusBadge}
      </p>

      {admin && (
        <p className="wi-banner">Urejaš želje osebe <b>{person.displayName}</b> kot admin urnika (rok in zaklep te ne omejujeta). Ko shraniš, oseba dobi obvestilo o spremembah; stanje oddaje ostane {submitted ? '»oddano«' : 'nespremenjeno'}.</p>
      )}
      {!admin && state === 'none' && <p className="wi-banner">Za {formatMonth(month)} zbiranje želja še ni odprto.</p>}
      {!admin && state === 'closed' && <p className="wi-banner">Urnik za {formatMonth(month)} je že v pripravi ali objavljen. Želje so samo za branje. Za spremembo izmene uporabi Menjave.</p>}
      {!admin && rules.canRequestChange && (
        <ChangeRequest person={person} month={month}
          reason={state === 'locked' ? 'Zbiranje želja je zaklenjeno.' : `Rok za oddajo je potekel ${formatDate(period!.wishDeadline)}.`} />
      )}
      {!admin && rules.canUnlock && (
        <div className="wi-banner wi-banner-ok wi-locked">
          <span><b>Želje so oddane in zaklenjene.</b> Do {formatDate(period!.wishDeadline)} (vključno) jih lahko odkleneš in popraviš; admin urnika bo obveščen o spremembah.</span>
          <button type="button" onClick={() => { unlock(person, month); clearSel(); setFlash(''); }}>Odkleni in uredi</button>
        </div>
      )}
      {!admin && rules.canEdit && submission?.submittedAt && (
        <p className="wi-banner">Urejaš že oddane želje. Spremembe veljajo šele, ko pritisneš <b>Ponovno oddaj</b>; admin bo prejel povzetek sprememb.</p>
      )}
      {flash && <p className="wi-flash" role="status">{flash}</p>}

      <div className="two">
        <div>
          {editable && !away && (
            <p className="note wi-hint" aria-live="polite">
              {sel.size ? <>Izbrani dnevi so označeni s kljukico. Tapni še kakšen dan ali spodaj izberi, kaj dodati.</>
                : <>Tapni dan ali več dni, nato izberi, kaj želiš dodati.<span className="wi-hint-more"> Z miško povleci čez več dni ali uporabi Shift+klik. Tipkovnica: puščice, Enter, Escape.</span></>}
            </p>
          )}

          {away ? (
            <p className="wi-banner">Označeno je <b>»Ta mesec me ni«</b>: koledarja ni treba izpolniti.</p>
          ) : (
            <>
              <WishCalendar month={month} holidays={holidays} effective={effective} standing={standing}
                readOnly={!editable} selection={sel} current={current}
                onToggle={toggle} onRange={addRange} onClear={clearSel} onCurrent={setCurrent} />
              <CalendarLegend />
            </>
          )}

          {showPick && (
            <div className="wi-pick" role="region" aria-label="Dodaj želje izbranim dnevom">
              <p className="wi-pick-head"><b>Izbranih dni: {sel.size}.</b> Kaj želiš dodati?</p>
              {extOpen ? (
                <form className="wi-ext" onSubmit={(e) => { e.preventDefault(); addType('EXT', { from: ext.from || undefined, to: ext.to || undefined, label: ext.label.trim() || undefined }); }}>
                  <label className="wi-field wi-grow"><span>Naziv obveznosti</span>
                    <input value={ext.label} maxLength={40} placeholder="npr. FZV do 13.00" onChange={(e) => setExt({ ...ext, label: e.target.value })} /></label>
                  <div className="row">
                    <label className="wi-field"><span>Od</span><input type="time" value={ext.from} onChange={(e) => setExt({ ...ext, from: e.target.value })} /></label>
                    <label className="wi-field"><span>Do</span><input type="time" value={ext.to} onChange={(e) => setExt({ ...ext, to: e.target.value })} /></label>
                  </div>
                  <div className="row">
                    <button type="submit" className="pri">Dodaj zunanjo obveznost</button>
                    <button type="button" onClick={() => setExtOpen(false)}>Nazaj</button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="wi-pick-grid" role="group" aria-label="Vrsta želje">
                    {WISH_TYPES.map((t) => (
                      <button key={t.type} type="button" className={`wi-tool wi-tb-${t.tone}`}
                        onClick={() => (t.type === 'EXT' ? setExtOpen(true) : addType(t.type))}>
                        <span className="wi-tcode" aria-hidden="true">{t.code}</span>{t.label}
                      </button>
                    ))}
                  </div>
                  <div className="row wi-pick-foot">
                    <button type="button" onClick={clearDays}>Počisti izbrane dni</button>
                    <button type="button" onClick={clearSel}>Prekliči izbiro</button>
                  </div>
                </>
              )}
            </div>
          )}

          {editable && !away && !admin && manualCount > 0 && rules.canRemoveAll && (
            confirmAll ? (
              <div className="wi-banner wi-banner-col" role="alertdialog" aria-label="Potrditev odstranitve vseh želja">
                <span><b>Odstranim vseh {manualCount} ročno vpisanih želja za {formatMonth(month)}?</b> Trajne želje ostanejo.</span>
                <div className="row">
                  <button type="button" className="pri" onClick={removeAll}>Da, odstrani vse</button>
                  <button type="button" onClick={() => setConfirmAll(false)}>Prekliči</button>
                </div>
              </div>
            ) : (
              <p><button type="button" className="small" onClick={() => setConfirmAll(true)}>Odstrani vse ({manualCount})</button></p>
            )
          )}
          {undo && (
            <div className="wi-undo" role="status">
              <span>Odstranjenih želja: {undo.length}.</span>
              <button type="button" onClick={() => { restoreWishes(undo); setUndo(null); setFlash(`Vrnjenih želja: ${undo.length}.`); }}>Razveljavi</button>
              <button type="button" className="small" aria-label="Skrij obvestilo" onClick={() => setUndo(null)}>×</button>
            </div>
          )}

          {current && !away && (
            <div className="wi-detail" aria-live="polite">
              <b>{WEEKDAYS_LONG[weekday(current)]}, {formatDate(current)}</b>
              {selDay.length === 0 && selCancelled.length === 0 && <span className="note"> · brez želje</span>}
              {selDay.map((w) => (
                <div key={w.wishId ?? w.standingId} className="row wi-detail-row">
                  <span><span className={`wi-chip wi-t-${wishInfo(w.type).tone}`}>{wishInfo(w.type).code}</span> {wishText(w)} · {w.priority === 'must' ? 'nujno' : 'zaželeno'}{w.source === 'standing' ? ' · trajna želja' : ''}{w.note && w.source === 'standing' ? ` (${w.note})` : ''}</span>
                  {editable && w.source === 'standing' && w.standingId && (
                    <button type="button" className="small" onClick={() => { edited(); setStandingException(w.standingId!, [current], true); }}>Prekliči za ta dan</button>
                  )}
                  {editable && w.source === 'manual' && (
                    <button type="button" className="small" onClick={() => { edited(); removeWishes(person.id, [current]); }}>Odstrani</button>
                  )}
                </div>
              ))}
              {selManual?.wishId && (editable || selManual.note) && (
                <label className="wi-field"><span>Opomba k temu dnevu (vidi jo samo admin urnika)</span>
                  <input value={selManual.note ?? ''} maxLength={120} disabled={!editable} placeholder="neobvezno"
                    onChange={(e) => patchWish(selManual.wishId!, { note: e.target.value || undefined })} /></label>
              )}
              {selCancelled.map((o) => {
                const sw = myStanding.find((s) => s.id === o.standingId);
                return (
                  <div key={o.standingId} className="row wi-detail-row">
                    <span className="note">Trajna želja preklicana za ta dan{sw ? `: ${describeStanding(sw)}` : ''}</span>
                    {editable && <button type="button" className="small" onClick={() => setStandingException(o.standingId, [current], false)}>Povrni</button>}
                  </div>
                );
              })}
            </div>
          )}

          {!admin && (
            <>
              <h3>Podatki oddaje</h3>
              {state === 'open' ? (
                <fieldset className="wi-form" disabled={!editable}>
                  <legend className="wi-vh">Podatki oddaje</legend>
                  <label className="wi-check"><input type="checkbox" checked={away} onChange={(e) => patchSubmission(person.id, month, { awayWholeMonth: e.target.checked })} /> Ta mesec me ni (cel mesec)</label>
                  <div className="row">
                    <Stepper label="Želeno število dnevnih izmen" value={submission?.wantedDayShifts} onChange={(v) => patchSubmission(person.id, month, { wantedDayShifts: v })} />
                    <Stepper label="Želeno število nočnih izmen" value={submission?.wantedNightShifts} onChange={(v) => patchSubmission(person.id, month, { wantedNightShifts: v })} />
                  </div>
                  <label className="wi-check"><input type="checkbox" checked={!!submission?.noOvertime} onChange={(e) => patchSubmission(person.id, month, { noOvertime: e.target.checked })} /> Ne želim nadur (samo polna obveza)</label>
                  <label className="wi-field"><span>Opomba za admina (vidi jo samo admin urnika)</span>
                    <textarea rows={3} value={submission?.freeText ?? ''} maxLength={600} placeholder="Kar ne gre v koledar."
                      onChange={(e) => patchSubmission(person.id, month, { freeText: e.target.value })} /></label>
                </fieldset>
              ) : (
                <SubmissionSummary submission={submission} showNote />
              )}
            </>
          )}
          {admin && (
            <>
              <h3>Podatki oddaje</h3>
              <SubmissionSummary submission={submission} showNote />
            </>
          )}

          {!admin && <StandingEditor person={person} list={myStanding} />}

          {!admin && rules.canEdit && (
            <div className="wi-submit">
              <button type="button" className="pri" onClick={() => { submit(person, month); clearSel(); edited(); }}>
                {submission?.submittedAt ? 'Ponovno oddaj' : 'Oddaj želje'}
              </button>
              <span className="note">Osnutek se shranjuje sproti. Rok: {period ? formatDate(period.wishDeadline) : '–'}.</span>
            </div>
          )}
          {admin && (
            <div className="wi-submit">
              <button type="button" className="pri" onClick={() => {
                const changed = adminSaved(actor, person, month, baseline.current);
                setAdminMsg(changed ? 'Spremembe so shranjene, oseba je obveščena.' : 'Ni sprememb.');
                baseline.current = db.list('wishes').filter((w) => w.personId === person.id && w.date.startsWith(month));
                onClose?.();
              }}>Shrani spremembe</button>
              <button type="button" onClick={() => {
                db.remove('wishes', ...db.list('wishes').filter((w) => w.personId === person.id && w.date.startsWith(month)).map((w) => w.id));
                restoreWishes(baseline.current);
                onClose?.();
              }}>Prekliči spremembe</button>
              {adminMsg && <span className="ok" role="status">{adminMsg}</span>}
            </div>
          )}
        </div>
        <CounterPanel person={person} month={month} effective={effective} submission={submission} />
      </div>

      {!admin && rules.canEdit && !showPick && (
        <div className="wi-sticky">
          <span>{away ? 'Ta mesec me ni' : <><b>{counter.shiftsMissing}</b> izmen do obveze</>} · {period ? deadlineText(today(), period.wishDeadline) : ''}</span>
          <button type="button" className="pri" onClick={() => { submit(person, month); clearSel(); edited(); }}>
            {submission?.submittedAt ? 'Ponovno oddaj' : 'Oddaj'}
          </button>
        </div>
      )}
    </section>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void }) {
  const set = (n: number) => onChange(Math.max(0, Math.min(31, n)));
  return (
    <div className="wi-field wi-stepper" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="row">
        <button type="button" aria-label="Manj" onClick={() => set((value ?? 0) - 1)} disabled={!value}>−</button>
        <input type="number" inputMode="numeric" min={0} max={31} aria-label={label} value={value ?? ''} placeholder="–"
          onChange={(e) => (e.target.value === '' ? onChange(undefined) : set(Number(e.target.value)))} />
        <button type="button" aria-label="Več" onClick={() => set((value ?? 0) + 1)}>+</button>
      </div>
    </div>
  );
}

/** After the deadline (or when the month is locked) the person can only send a message to the admin. */
function ChangeRequest({ person, month, reason }: { person: Person; month: YearMonth; reason: string }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <div className="wi-banner wi-banner-col wi-request">
      <span><b>{reason}</b> Želje so samo za branje. Spremembo lahko zaprosiš pri adminu urnika; admin jo vnese sam.</span>
      {sent && <span className="ok" role="status">Prošnja je poslana adminu urnika.</span>}
      <form className="wi-form" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; requestChange(person, month, text); setText(''); setSent(true); }}>
        <label className="wi-field"><span>Prošnja za spremembo: sporočilo adminu</span>
          <textarea rows={3} required maxLength={400} value={text} placeholder="npr. prosto 2. in 3. namesto 3. in 4." onChange={(e) => { setText(e.target.value); setSent(false); }} /></label>
        <div className="row"><button type="submit" className="pri">Pošlji prošnjo</button></div>
      </form>
    </div>
  );
}

const STANDING_TYPES: WishType[] = ['XN', 'XD', 'X', 'F', 'WD', 'WN', 'MENTOR', 'EXT'];
const WHEN_OPTIONS: { value: string; label: string; weekday: number | null; weekendOnly: boolean }[] = [
  { value: 'weekend', label: 'ob vikendih (sob, ned)', weekday: null, weekendOnly: true },
  ...WEEKDAYS_SHORT.map((_, i) => ({ value: `d${i}`, label: describeStanding({ weekday: i, type: 'X' }).split(' · ')[1], weekday: i, weekendOnly: false })),
  { value: 'all', label: 'vsak dan', weekday: null, weekendOnly: false },
];

function StandingEditor({ person, list }: { person: Person; list: StandingWish[] }) {
  const [type, setType] = useState<WishType>('XN');
  const [when, setWhen] = useState('d1');
  const [note, setNote] = useState('');
  return (
    <details className="wi-standing-box" open={list.length > 0}>
      <summary><b>Trajne želje</b> <span className="note">({list.length}) vsak mesec se predizpolnijo kot predlog</span></summary>
      {list.length === 0 ? <p className="note">Nimaš trajnih želja. Primer: »Ne noč ob torkih«, »Ne noč ob vikendih«.</p> : (
        <ul className="wi-standing-list">
          {list.map((s) => (
            <li key={s.id} className="row">
              <span><span className={`wi-chip wi-t-${wishInfo(s.type).tone}`}>↻ {wishInfo(s.type).code}</span> {describeStanding(s)}{s.note ? ` (${s.note})` : ''}</span>
              <button type="button" className="small" aria-label={`Odstrani trajno željo: ${describeStanding(s)}`} onClick={() => db.remove('standingWishes', s.id)}>Odstrani</button>
            </li>
          ))}
        </ul>
      )}
      <form className="row wi-standing-add" onSubmit={(e) => {
        e.preventDefault();
        const w = WHEN_OPTIONS.find((o) => o.value === when)!;
        addStanding(person.id, { type, weekday: w.weekday, weekendOnly: w.weekendOnly, note: note.trim() || undefined });
        setNote('');
      }}>
        <label className="wi-field"><span>Vrsta</span>
          <select value={type} onChange={(e) => setType(e.target.value as WishType)}>
            {STANDING_TYPES.map((t) => <option key={t} value={t}>{wishInfo(t).label}</option>)}
          </select></label>
        <label className="wi-field"><span>Kdaj</span>
          <select value={when} onChange={(e) => setWhen(e.target.value)}>
            {WHEN_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select></label>
        <label className="wi-field wi-grow"><span>Opomba (neobvezno)</span>
          <input value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} /></label>
        <button type="submit">Dodaj trajno željo</button>
      </form>
      <p className="note">Trajno željo lahko za posamezen dan prekličeš v koledarju (»Počisti izbrane dni« ali »Prekliči za ta dan«). Ročno vpisana želja na isti dan jo nadomesti.</p>
    </details>
  );
}
