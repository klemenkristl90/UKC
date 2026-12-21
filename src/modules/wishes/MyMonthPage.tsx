// "Moj mesec": the employee enters wishes for the month that is being collected.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { db, newId, useTable } from '@/data/db';
import { formatDate, formatMonth, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import type { ISODate, MonthPeriod, Person, StandingWish, Wish, WishType, YearMonth } from '@/domain/types';
import { collectState, deadlineText, describeStanding, WISH_TYPES, wishInfo } from '@/domain/wishes';
import {
  addStanding, findSubmission, patchSubmission, patchWish, removeWishes, reopen, requestChange,
  setStandingException, setWishes, submit,
} from './actions';
import { CalendarLegend, CounterPanel, SubmissionSummary, useCounter, usePersonMonth, WEEKDAYS_LONG, WishCalendar, wishText } from './parts';
import { formatDateTime, today } from './today';

type Tool = WishType | 'ERASE';

/** The month that is collecting wishes, otherwise the latest known one. */
export function defaultMonth(periods: MonthPeriod[]): YearMonth {
  const sorted = [...periods].sort((a, b) => a.month.localeCompare(b.month));
  return (sorted.find((p) => p.status === 'collecting') ?? sorted.find((p) => p.status === 'locked') ?? sorted[sorted.length - 1])?.month ?? today().slice(0, 7);
}

export function MonthSelect({ month, onChange }: { month: YearMonth; onChange: (m: YearMonth) => void }) {
  const periods = useTable('periods');
  const months = [...new Set([...periods.map((p) => p.month), month])].sort();
  return (
    <label className="wi-inline">
      <span className="note">Mesec</span>
      <select value={month} onChange={(e) => onChange(e.target.value)}>
        {months.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
      </select>
    </label>
  );
}

export function MyMonthPage() {
  const { person } = useSession();
  const periods = useTable('periods');
  const [picked, setPicked] = useState<YearMonth | null>(null);
  const month = picked ?? defaultMonth(periods);
  if (!person) {
    return <section><h2>Moj mesec</h2><p>Za oddajo želja se najprej prijavi.</p></section>;
  }
  return <MyMonth key={`${person.id}|${month}`} person={person} month={month} onMonth={setPicked} />;
}

function MyMonth({ person, month, onMonth }: { person: Person; month: YearMonth; onMonth: (m: YearMonth) => void }) {
  const periods = useTable('periods');
  const submissions = useTable('wishSubmissions');
  const standingAll = useTable('standingWishes');
  const period = periods.find((p) => p.month === month);
  const state = collectState(period, today());
  // Privacy: this page only ever reads the signed-in person's rows.
  const submission = findSubmission(submissions, person.id, month);
  const { effective, standing, groups, holidays } = usePersonMonth(person.id, month);
  const counter = useCounter(person, month, effective);
  const myStanding = useMemo(() => standingAll.filter((s) => s.personId === person.id), [standingAll, person.id]);

  const submitted = submission?.status === 'submitted';
  const away = !!submission?.awayWholeMonth;
  const open = state === 'open';
  const editable = open && !submitted;

  const [tool, setTool] = useState<Tool>('X');
  const [priority, setPriority] = useState<Wish['priority']>('must');
  const [altGroup, setAltGroup] = useState<string | null>(null);
  const [rangeMode, setRangeMode] = useState(false);
  const [ext, setExt] = useState({ from: '', to: '', label: '' });
  const [selected, setSelected] = useState<ISODate | null>(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');

  const pickTool = (t: Tool) => {
    setTool(t);
    if (t !== 'ERASE') setPriority(wishInfo(t).defaultPriority);
  };

  const erase = (dates: ISODate[]) => {
    const manual = dates.filter((d) => effective.some((w) => w.date === d && w.source === 'manual'));
    removeWishes(person.id, manual);
    // On days without a manual wish the eraser switches the standing suggestion off for that day.
    const rest = dates.filter((d) => !manual.includes(d));
    for (const sw of myStanding) {
      const hit = rest.filter((d) => standing.some((o) => o.date === d && o.standingId === sw.id && !o.cancelled));
      if (hit.length) setStandingException(sw.id, hit, true);
    }
  };
  const apply = (dates: ISODate[]) => {
    if (!editable || away) return;
    setFlash(''); setError('');
    setSelected(dates[dates.length - 1]);
    if (tool === 'ERASE') { erase(dates); return; }
    if (dates.length === 1 && !altGroup) {
      const cur = effective.find((w) => w.date === dates[0] && w.source === 'manual');
      if (cur && cur.type === tool && cur.priority === priority && !cur.altGroup) { removeWishes(person.id, dates); return; }
    }
    setWishes(person.id, dates, { type: tool, priority, altGroup: altGroup ?? undefined, ...(tool === 'EXT' ? ext : {}) });
  };

  const trySubmit = () => {
    const needsRotation = person.category !== 'specialist';
    if (needsRotation && !away && !submission?.rotationPlace?.trim()) {
      setError('Vpiši, kje krožiš ta mesec (obvezno za specializante).');
      document.getElementById('wi-rotation')?.focus();
      return;
    }
    setError(''); setAltGroup(null); setRangeMode(false);
    submit(person, month);
    setFlash('Želje so oddane. Do roka jih lahko še urediš in ponovno oddaš.');
  };

  const statusBadge = submitted
    ? <span className="badge wi-ok">Oddano {submission?.submittedAt ? formatDateTime(submission.submittedAt) : ''}</span>
    : submission?.submittedAt
      ? <span className="badge red">Spremembe še niso oddane</span>
      : <span className="badge">{submission ? 'Osnutek' : 'Ni oddano'}</span>;

  const selDay = selected ? effective.filter((w) => w.date === selected) : [];
  const selManual = selDay.find((w) => w.source === 'manual');
  const selCancelled = selected ? standing.filter((o) => o.date === selected && o.cancelled) : [];

  return (
    <section className="wi-page">
      <div className="row wi-head">
        <h2>Moj mesec</h2>
        <MonthSelect month={month} onChange={onMonth} />
      </div>
      <p className="row wi-status" role="status">
        <span>{person.displayName}</span>
        {period && state !== 'closed' && <span className={`badge ${state === 'open' ? '' : 'red'}`}>Rok {formatDate(period.wishDeadline)} · {deadlineText(today(), period.wishDeadline)}</span>}
        {state !== 'none' && state !== 'closed' && statusBadge}
      </p>

      {state === 'none' && <p className="wi-banner">Za {formatMonth(month)} zbiranje želja še ni odprto.</p>}
      {state === 'closed' && <p className="wi-banner">Urnik za {formatMonth(month)} je že v pripravi ali objavljen. Želje so samo za branje. Za spremembo izmene uporabi Menjave.</p>}
      {(state === 'locked' || state === 'past_deadline') && (
        <ChangeRequest person={person} month={month}
          reason={state === 'locked' ? 'Zbiranje želja je zaklenjeno.' : `Rok za oddajo je potekel ${formatDate(period!.wishDeadline)}.`} />
      )}
      {open && submitted && (
        <div className="wi-banner wi-banner-ok">
          <span>{flash || 'Želje so oddane.'} Koledar je zaklenjen, dokler ne izbereš urejanja.</span>
          <button type="button" onClick={() => { reopen(person, month); setFlash(''); }}>Uredi in ponovno oddaj</button>
        </div>
      )}
      {open && !submitted && submission?.submittedAt && (
        <p className="wi-banner">Urejaš že oddane želje. Spremembe veljajo šele, ko pritisneš <b>Ponovno oddaj</b>.</p>
      )}

      <div className="two">
        <div>
          {editable && !away && (
            <div className="wi-toolbar">
              <div className="wi-tools" role="group" aria-label="Vrsta želje">
                {WISH_TYPES.map((t) => (
                  <button key={t.type} type="button" className={`wi-tool wi-tb-${t.tone}`} aria-pressed={tool === t.type} onClick={() => pickTool(t.type)}>
                    <span className="wi-tcode" aria-hidden="true">{t.code}</span>{t.label}
                  </button>
                ))}
                <button type="button" className="wi-tool" aria-pressed={tool === 'ERASE'} onClick={() => pickTool('ERASE')}>
                  <span className="wi-tcode" aria-hidden="true">⌫</span>Radirka
                </button>
              </div>
              <div className="row wi-opts">
                {tool !== 'ERASE' && (
                  <div className="wi-seg" role="group" aria-label="Prioriteta">
                    <button type="button" aria-pressed={priority === 'must'} onClick={() => setPriority('must')}>Nujno</button>
                    <button type="button" aria-pressed={priority === 'nice'} onClick={() => setPriority('nice')}>Zaželeno</button>
                  </div>
                )}
                <button type="button" aria-pressed={rangeMode} onClick={() => setRangeMode(!rangeMode)} title="Tapni prvi in zadnji dan razpona">Razpon od–do</button>
                {tool !== 'ERASE' && (
                  <button type="button" aria-pressed={!!altGroup} onClick={() => setAltGroup(altGroup ? null : newId('alt'))}
                    title="Dnevi, ki jih označiš zdaj, pomenijo: eden od teh dni">
                    Eden od teh dni
                  </button>
                )}
              </div>
              {tool === 'EXT' && (
                <div className="row wi-ext">
                  <label className="wi-field wi-grow"><span>Naziv obveznosti</span>
                    <input value={ext.label} maxLength={40} placeholder="npr. FZV do 13.00" onChange={(e) => setExt({ ...ext, label: e.target.value })} /></label>
                  <label className="wi-field"><span>Od</span><input type="time" value={ext.from} onChange={(e) => setExt({ ...ext, from: e.target.value })} /></label>
                  <label className="wi-field"><span>Do</span><input type="time" value={ext.to} onChange={(e) => setExt({ ...ext, to: e.target.value })} /></label>
                </div>
              )}
              <p className="note wi-hint" aria-live="polite">
                {altGroup ? 'Označi dneve, med katerimi naj admin izbere enega. Ko končaš, izklopi »Eden od teh dni«.'
                  : rangeMode ? 'Tapni prvi dan, nato zadnji dan razpona.'
                    : <>Tapni dan za vpis izbrane vrste; ponoven tap jo odstrani.<span className="wi-hint-more"> Z miško povleci čez več dni ali uporabi Shift+klik. Tipkovnica: puščice, Enter, Delete.</span></>}
              </p>
            </div>
          )}

          {away ? (
            <p className="wi-banner">Označeno je <b>»Ta mesec me ni«</b>: koledarja ni treba izpolniti.</p>
          ) : (
            <>
              <WishCalendar month={month} holidays={holidays} effective={effective} standing={standing} groups={groups}
                readOnly={!editable} rangeMode={rangeMode} selected={selected}
                onApply={apply} onErase={(d) => { if (editable) erase(d); }} onSelect={setSelected} />
              <CalendarLegend groups={groups} />
            </>
          )}

          {selected && !away && (
            <div className="wi-detail" aria-live="polite">
              <b>{WEEKDAYS_LONG[weekday(selected)]}, {formatDate(selected)}</b>
              {selDay.length === 0 && selCancelled.length === 0 && <span className="note"> · brez želje</span>}
              {selDay.map((w) => (
                <div key={w.wishId ?? w.standingId} className="row wi-detail-row">
                  <span><span className={`wi-chip wi-t-${wishInfo(w.type).tone}`}>{wishInfo(w.type).code}</span> {wishText(w)} · {w.priority === 'must' ? 'nujno' : 'zaželeno'}{w.source === 'standing' ? ' · trajna želja' : ''}{w.note && w.source === 'standing' ? ` (${w.note})` : ''}</span>
                  {editable && w.source === 'standing' && w.standingId && (
                    <button type="button" className="small" onClick={() => setStandingException(w.standingId!, [selected], true)}>Prekliči za ta dan</button>
                  )}
                  {editable && w.source === 'manual' && (
                    <button type="button" className="small" onClick={() => removeWishes(person.id, [selected])}>Odstrani</button>
                  )}
                </div>
              ))}
              {selManual?.wishId && (editable || selManual.note) && (
                <label className="wi-field"><span>Opomba k temu dnevu</span>
                  <input value={selManual.note ?? ''} maxLength={120} disabled={!editable} placeholder="neobvezno"
                    onChange={(e) => patchWish(selManual.wishId!, { note: e.target.value || undefined })} /></label>
              )}
              {selCancelled.map((o) => {
                const sw = myStanding.find((s) => s.id === o.standingId);
                return (
                  <div key={o.standingId} className="row wi-detail-row">
                    <span className="note">Trajna želja preklicana za ta dan{sw ? `: ${describeStanding(sw)}` : ''}</span>
                    {editable && <button type="button" className="small" onClick={() => setStandingException(o.standingId, [selected], false)}>Povrni</button>}
                  </div>
                );
              })}
            </div>
          )}

          <h3>Podatki oddaje</h3>
          {open ? (
            <fieldset className="wi-form" disabled={!editable}>
              <legend className="wi-vh">Podatki oddaje</legend>
              <label className="wi-check"><input type="checkbox" checked={away} onChange={(e) => patchSubmission(person.id, month, { awayWholeMonth: e.target.checked })} /> Ta mesec me ni (cel mesec)</label>
              <label className="wi-field"><span>Kje krožim ta mesec{person.category !== 'specialist' ? ' (obvezno)' : ''}</span>
                <input id="wi-rotation" value={submission?.rotationPlace ?? ''} maxLength={60} placeholder="npr. EzB, anestezija, ZD"
                  onChange={(e) => patchSubmission(person.id, month, { rotationPlace: e.target.value })} /></label>
              <div className="row">
                <Stepper label="Želeno število dnevnih izmen" value={submission?.wantedDayShifts} onChange={(v) => patchSubmission(person.id, month, { wantedDayShifts: v })} />
                <Stepper label="Želeno število nočnih izmen" value={submission?.wantedNightShifts} onChange={(v) => patchSubmission(person.id, month, { wantedNightShifts: v })} />
              </div>
              <label className="wi-check"><input type="checkbox" checked={!!submission?.noOvertime} onChange={(e) => patchSubmission(person.id, month, { noOvertime: e.target.checked })} /> Ne želim nadur (samo polna obveza)</label>
              <label className="wi-field"><span>Sporočilo adminu urnika</span>
                <textarea rows={3} value={submission?.freeText ?? ''} maxLength={600} placeholder="Kar ne gre v koledar."
                  onChange={(e) => patchSubmission(person.id, month, { freeText: e.target.value })} /></label>
              <label className="wi-field wi-confbox"><span>🔒 Zaupna opomba: vidi jo samo admin urnika</span>
                <textarea rows={2} value={submission?.confidentialNote ?? ''} maxLength={600} placeholder="npr. zdravstveni razlog"
                  onChange={(e) => patchSubmission(person.id, month, { confidentialNote: e.target.value })} />
                <span className="note">Sodelavci, urejevalci enot in tajnica te opombe ne vidijo.</span></label>
            </fieldset>
          ) : (
            <>
              <SubmissionSummary submission={submission} />
              {submission?.confidentialNote && <p className="note">🔒 Zaupna opomba (vidiš jo ti in admin urnika): {submission.confidentialNote}</p>}
            </>
          )}

          <StandingEditor person={person} list={myStanding} />

          {open && !submitted && (
            <div className="wi-submit">
              {error && <p className="red" role="alert">{error}</p>}
              <button type="button" className="pri" onClick={trySubmit}>{submission?.submittedAt ? 'Ponovno oddaj' : 'Oddaj želje'}</button>
              <span className="note">Osnutek se shranjuje sproti. Rok: {period ? formatDate(period.wishDeadline) : '–'}.</span>
            </div>
          )}
        </div>
        <CounterPanel person={person} month={month} effective={effective} submission={submission} />
      </div>

      {open && !submitted && (
        <div className="wi-sticky">
          <span>{away ? 'Ta mesec me ni' : <><b>{counter.shiftsMissing}</b> izmen do obveze</>} · {period ? deadlineText(today(), period.wishDeadline) : ''}</span>
          <button type="button" className="pri" onClick={trySubmit}>{submission?.submittedAt ? 'Ponovno oddaj' : 'Oddaj'}</button>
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

function ChangeRequest({ person, month, reason }: { person: Person; month: YearMonth; reason: string }) {
  const [openForm, setOpenForm] = useState(false);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <div className="wi-banner wi-banner-col">
      <span><b>{reason}</b> Želje so samo za branje. Spremembo lahko zaprosiš pri adminu urnika.</span>
      {sent && <span className="ok" role="status">Prošnja je poslana adminu urnika.</span>}
      {!openForm && <button type="button" onClick={() => { setOpenForm(true); setSent(false); }}>Prošnja za spremembo</button>}
      {openForm && (
        <form className="wi-form" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; requestChange(person, month, text); setText(''); setOpenForm(false); setSent(true); }}>
          <label className="wi-field"><span>Kaj želiš spremeniti?</span>
            <textarea rows={3} required maxLength={400} value={text} placeholder="npr. prosto 2. in 3. namesto 3. in 4." onChange={(e) => setText(e.target.value)} /></label>
          <div className="row">
            <button type="submit" className="pri">Pošlji prošnjo</button>
            <button type="button" onClick={() => setOpenForm(false)}>Prekliči</button>
          </div>
        </form>
      )}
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
      <p className="note">Trajno željo lahko za posamezen dan prekličeš v koledarju (radirka ali »Prekliči za ta dan«). Ročno vpisana želja na isti dan jo nadomesti.</p>
    </details>
  );
}
