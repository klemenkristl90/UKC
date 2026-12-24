// Menjave: new request, "waiting for me", shift market, my requests, the whole schedule for swaps (grid);
// admin list (every swap is confirmed by the admin) and the admin's change log.
import { ShareButton } from '@/ui/ShareButton';
import { useEffect, useMemo, useState } from 'react';
import { useRoute } from '@/ui/router';
import { Offers, SickPanel } from './SickPage';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import type { Assignment, SwapRequest } from '@/domain/types';
import { evaluateSwap, type SwapContext, type SwapEvaluation, type SwapOp } from '@/domain/swaps';
import { shiftTypeMap } from '@/domain/shiftTypes';
import { adminDecideSwap, cancelSwap, createSwap, describeSwap, respondSwap, SCHEDULE_CHANGE, takeFromMarket, type Result } from './actions';
import { today } from './published';
import { isOpen } from '@/domain/requests';
import { RequestsPanel } from '@/modules/requests/RequestsPage';
import { CopyText, dayLabel, Empty, Feedback, Field, Segments, timeLabel, usePersonNames, usePublished } from './ui';
import { isRostered } from '@/domain/persons';

const STATUS: Record<SwapRequest['status'], string> = {
  waiting_counterpart: 'čaka nasprotno stran', waiting_admin: 'čaka potrditev admina', approved: 'potrjeno', rejected: 'zavrnjeno', cancelled: 'preklicano',
};
const TYPE: Record<SwapRequest['type'], string> = { swap: 'Menjava 1:1', takeover: 'Prevzem', market: 'Borza' };

export function useSwapContext(): SwapContext {
  const { assignments } = usePublished();
  const persons = useTable('persons');
  const types = useTable('shiftTypes');
  const rules = useTable('coverageRules');
  const holidays = useTable('holidays');
  const sick = useTable('sickReports');
  return useMemo(() => ({ assignments, persons, types, rules, holidays, openSick: sick.filter((r) => r.status === 'reported') }), [assignments, persons, types, rules, holidays, sick]);
}

function statusLabel(s: SwapRequest): string {
  if (s.type === 'market' && s.status === 'waiting_counterpart') return 'na borzi';
  return STATUS[s.status];
}
/** Every open swap is shown in red wherever the scheduler sees it: it waits for somebody's action. */
export const isOpenSwap = (x: { status: string }) => x.status === 'waiting_counterpart' || x.status === 'waiting_admin';
function StatusBadge({ s }: { s: SwapRequest }) {
  const open = s.status === 'waiting_counterpart' || s.status === 'waiting_admin';
  return <span className={`badge ${open ? 'red' : ''} ${s.status === 'approved' ? 'ot-badge-ok' : ''}`}>{statusLabel(s)}</span>;
}

/** What happens after the counterpart agrees: the admin always confirms; the check only tells what he will look at. */
export function Outcome({ e }: { e: SwapEvaluation }) {
  if (e.decision === 'clean') return <span className="note ok">Brez opozoril. Po potrditvi menjavo potrdi še admin, urnik se spremeni šele nato.</span>;
  if (e.decision === 'review') return <span className="note">Po potrditvi menjavo potrdi admin (opozorilo: {e.reasons.join('; ')}). Urnik se spremeni šele nato.</span>;
  return <span className="note red">Ni mogoče: {e.reasons.join('; ')}.</span>;
}

type View = 'mine' | 'absence' | 'sick' | 'all' | 'log';

/** One tab for swaps and sick leave (decision of 21. 12. 2026): both end with the admin changing the schedule. */
export function SwapsPage() {
  const { person, isAdmin } = useSession();
  const route = useRoute();
  const routeView: View | null = route === 'bolniska' ? 'sick' : route === 'odsotnosti' || route === 'zahteve' ? 'absence' : null;
  const [view, setView] = useState<View>(routeView ?? 'mine');
  const requests = useTable('requests');
  const sickReports = useTable('sickReports');
  const swaps = useTable('swaps');
  useEffect(() => { if (routeView) setView(routeView); }, [routeView]);
  if (!person) return <section><h2>Menjave in odsotnosti</h2><Empty>Za menjave in bolniško se prijavi.</Empty></section>;
  const waitingSwaps = swaps.filter((x) => x.status === 'waiting_admin').length;
  const openAbs = isAdmin ? requests.filter((r) => isOpen(r) && r.personId !== person.id).length : 0;
  const openSick = sickReports.filter((r) => r.status === 'reported').length;
  const options: [View, string][] = [
    ['mine', isAdmin ? 'Moje menjave' : 'Menjave'], ['absence', openAbs ? `Odsotnosti (${openAbs})` : 'Odsotnosti'], ['sick', isAdmin && openSick ? `Bolniška (${openSick})` : 'Bolniška'],
    ...(isAdmin ? [['all', waitingSwaps ? `Menjave za potrditev (${waitingSwaps})` : 'Vse menjave'] as [View, string], ['log', 'Dnevnik sprememb'] as [View, string]] : []),
  ];
  // The administrator lands on what waits for a decision, not on their own swaps.
  const [auto, setAuto] = useState(true);
  const preferred: View = !isAdmin || routeView || !auto ? view : waitingSwaps ? 'all' : openAbs ? 'absence' : openSick ? 'sick' : view;
  const current = options.some(([v]) => v === preferred) ? preferred : 'mine';
  return (
    <section className="ot" key={person.id}>
      <div className="row ot-head">
        <h2>Menjave in odsotnosti</h2>
        <Segments label="Pogled" value={current} onChange={(v) => { setAuto(false); setView(v); }} options={options} />
      </div>
      <Offers meId={person.id} />
      {current === 'mine' && <Mine key={person.id} meId={person.id} />}
      {current === 'absence' && <RequestsPanel key={person.id} scope="absence" />}
      {current === 'sick' && <SickPanel key={person.id} meId={person.id} isAdmin={isAdmin} />}
      {current === 'all' && <AdminList meId={person.id} />}
      {current === 'log' && <ChangeLog />}
    </section>
  );
}

function Mine({ meId }: { meId: string }) {
  const swaps = useTable('swaps');
  const ctx = useSwapContext();
  const name = usePersonNames();
  const [result, setResult] = useState<Result | null>(null);
  const sorted = useMemo(() => [...swaps].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [swaps]);
  const waiting = sorted.filter((s) => s.status === 'waiting_counterpart' && s.counterpartId === meId);
  const market = sorted.filter((s) => s.type === 'market' && s.status === 'waiting_counterpart' && !s.counterpartId);
  // Privacy: only requests where I am the requester or the counterpart.
  const mine = sorted.filter((s) => s.requesterId === meId || s.counterpartId === meId);

  return (
    <div className="two">
      <div>
        <Feedback result={result} />
        <div className="panel">
          <h3>Čaka name {waiting.length > 0 && <span className="badge red">{waiting.length}</span>}</h3>
          {waiting.length === 0 && <Empty>Nobena prošnja ne čaka na tvojo potrditev.</Empty>}
          {waiting.map((s) => (
            <div key={s.id} className="ot-card ot-open-swap">
              <div><b>{TYPE[s.type]}</b>: {s.type === 'swap'
                ? <>{name(s.requesterId)} ti daje <b>{s.fromCode}</b> {dayLabel(s.fromDate)}, ti daš <b>{s.toCode}</b> {dayLabel(s.toDate ?? '')}.</>
                : <>{name(s.requesterId)} prosi, da prevzameš <b>{s.fromCode}</b> {dayLabel(s.fromDate)}.</>}</div>
              {s.note && <div className="note">Opomba: {s.note}</div>}
              <Outcome e={evaluateSwap(s, ctx)} />
              <div className="row">
                <button className="pri" onClick={() => setResult(respondSwap(meId, s.id, true))} disabled={evaluateSwap(s, ctx).decision === 'blocked'}>Potrdi</button>
                <button onClick={() => setResult(respondSwap(meId, s.id, false))}>Zavrni</button>
              </div>
            </div>
          ))}
        </div>

        <div className="panel">
          <h3>Borza izmen</h3>
          <p className="note">Izmene, ki jih sodelavci ponujajo v prevzem. Prevzame lahko vsak, ki s tem ne krši pravil (počitek po nočni, dve izmeni isti dan, samostojnost). Prevzem vedno potrdi admin.</p>
          {market.length === 0 && <Empty>Na borzi ni ponudb.</Empty>}
          {market.map((s) => {
            const own = s.requesterId === meId;
            const e = own ? null : evaluateSwap({ ...s, counterpartId: meId }, ctx);
            return (
              <div key={s.id} className="ot-card">
                <div><b>{s.fromCode}</b> {dayLabel(s.fromDate)} <span className="note">ponuja {own ? 'ti' : name(s.requesterId)}</span></div>
                {s.note && <div className="note">Opomba: {s.note}</div>}
                {e && e.decision === 'blocked' && <span className="note red">Ne moreš prevzeti: {e.reasons.join('; ')}.</span>}
                {e && e.decision === 'review' && <span className="note">Po prevzemu izmeno potrdi admin (opozorilo: {e.reasons.join('; ')}).</span>}
                {e && e.decision === 'clean' && <span className="note ok">Brez opozoril. Po prevzemu izmeno potrdi admin, do takrat ostane pri {name(s.requesterId)}.</span>}
                <div className="row">
                  {own
                    ? <><button onClick={() => setResult(cancelSwap(meId, s.id))}>Umakni ponudbo</button><ShareButton route="menjave" text={`Oddajam izmeno: ${describeSwap(s)}. Kdo jo lahko prevzame? Poglej v Urnik UC, Menjave.`} /></>
                    : <button className="pri" disabled={e?.decision === 'blocked'} onClick={() => setResult(takeFromMarket(meId, s.id))}>Prevzemi</button>}
                </div>
              </div>
            );
          })}
        </div>

        <div className="panel">
          <h3>Moje prošnje</h3>
          {mine.length === 0 && <Empty>Nimaš še nobene prošnje.</Empty>}
          {mine.map((s) => (
            <div key={s.id} className={`ot-card${isOpenSwap(s) ? ' ot-open-swap' : ''}`}>
              <div className="row ot-between"><span><b>{TYPE[s.type]}</b> <span className="note">{timeLabel(s.createdAt)}</span></span><StatusBadge s={s} /></div>
              <div>{describeSwap(s)}</div>
              {s.note && <div className="note">Opomba: {s.note}</div>}
              {s.status === 'waiting_admin' && <div className="note">Obe strani sta potrdili. Čaka potrditev admina, urnik se do takrat ne spremeni.{s.checkNote ? ` Preverjanje: ${s.checkNote}` : ''}</div>}
              {s.decisionNote && <div className="note">Razlog: {s.decisionNote}</div>}
              {s.requesterId === meId && (s.status === 'waiting_counterpart' || s.status === 'waiting_admin') && (
                <div className="row"><button className="small" onClick={() => setResult(cancelSwap(meId, s.id))}>Prekliči</button>
                  {s.status === 'waiting_counterpart' && <ShareButton route="menjave" text={`Prošnja za menjavo: ${describeSwap(s)}. Prosim, potrdi ali zavrni v Urnik UC, Menjave.`} />}</div>
              )}
            </div>
          ))}
        </div>
      </div>
      <NewRequest meId={meId} ctx={ctx} />
    </div>
  );
}

function NewRequest({ meId, ctx }: { meId: string; ctx: SwapContext }) {
  const tmap = useMemo(() => shiftTypeMap(ctx.types), [ctx.types]);
  const isShift = (a: Assignment) => tmap.get(a.code)?.kind === 'shift' && a.date >= today();
  const myShifts = useMemo(() => ctx.assignments.filter((a) => a.personId === meId && isShift(a)).sort((a, b) => a.date.localeCompare(b.date)), [ctx, meId]);
  const [fromId, setFromId] = useState('');
  const [type, setType] = useState<SwapRequest['type']>('swap');
  const [counterpartId, setCounterpartId] = useState('');
  const [toId, setToId] = useState('');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const from = myShifts.find((a) => a.id === fromId);
  const others = useMemo(() => ctx.persons.filter((p) => isRostered(p) && p.id !== meId), [ctx.persons, meId]);
  const base: SwapOp | null = from ? { type, requesterId: meId, fromDate: from.date, fromCode: from.code } : null;

  // Takeover: who can take my shift.
  const takeover = useMemo(() => (base && type === 'takeover'
    ? others.map((p) => ({ p, e: evaluateSwap({ ...base, counterpartId: p.id }, ctx) }))
    : []), [fromId, type, ctx]);
  // Swap: the chosen person's future shifts, each checked.
  const theirShifts = useMemo(() => (base && type === 'swap' && counterpartId
    ? ctx.assignments.filter((a) => a.personId === counterpartId && isShift(a)).sort((a, b) => a.date.localeCompare(b.date))
      .map((a) => ({ a, e: evaluateSwap({ ...base, counterpartId, toDate: a.date, toCode: a.code }, ctx) }))
    : []), [fromId, type, counterpartId, ctx]);
  const to = theirShifts.find((x) => x.a.id === toId);
  const complete = !!from && (type === 'market' || (type === 'takeover' && !!counterpartId) || (type === 'swap' && !!to && to.e.decision !== 'blocked'));

  const submit = () => {
    if (!base || !complete) return;
    const r = createSwap(meId, { ...base, counterpartId: counterpartId || undefined, toDate: to?.a.date, toCode: to?.a.code }, note);
    setResult(r);
    if (r.ok) { setFromId(''); setCounterpartId(''); setToId(''); setNote(''); }
  };

  return (
    <aside className="panel ot-form" aria-labelledby="ot-new-swap">
      <h3 id="ot-new-swap">Nova prošnja</h3>
      {myShifts.length === 0 ? <Empty>V objavljenem urniku nimaš prihodnjih izmen.</Empty> : (
        <>
          <Field label="1. Moja izmena" hint="Datum in koda izmene sta vedno del prošnje.">
            <select value={fromId} onChange={(e) => { setFromId(e.target.value); setToId(''); setResult(null); }}>
              <option value="">Izberi izmeno …</option>
              {myShifts.map((a) => <option key={a.id} value={a.id}>{dayLabel(a.date)} · {a.code}</option>)}
            </select>
          </Field>
          <fieldset className="ot-fieldset" disabled={!from}>
            <legend className="ot-label">2. Vrsta</legend>
            {([['swap', 'Menjava 1:1', 'zamenjam izmeno z izmeno sodelavca'], ['takeover', 'Prevzem', 'sodelavec prevzame mojo izmeno'], ['market', 'Na borzo', 'prevzame kdorkoli, ki lahko']] as const).map(([v, t, d]) => (
              <label key={v} className="ot-radio">
                <input type="radio" name="ot-swap-type" checked={type === v} onChange={() => { setType(v); setCounterpartId(''); setToId(''); }} />
                <span><b>{t}</b> <span className="note">{d}</span></span>
              </label>
            ))}
          </fieldset>
          {from && type === 'swap' && (
            <>
              <Field label="3. S kom">
                <select value={counterpartId} onChange={(e) => { setCounterpartId(e.target.value); setToId(''); }}>
                  <option value="">Izberi osebo …</option>
                  {others.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
                </select>
              </Field>
              {counterpartId && (
                <fieldset className="ot-fieldset">
                  <legend className="ot-label">4. Izmena sodelavca</legend>
                  {theirShifts.length === 0 && <Empty>Oseba nima prihodnjih izmen.</Empty>}
                  {theirShifts.length > 0 && theirShifts.every((x) => x.e.decision === 'blocked') && (
                    <p className="note red">Z nobeno izmeno te osebe menjava ni mogoča brez kršitve pravil. Izberi drugo osebo ali drugo svojo izmeno.</p>
                  )}
                  <div className="ot-options">
                    {theirShifts.map(({ a, e }) => (
                      <label key={a.id} className={`ot-radio ${e.decision === 'blocked' ? 'ot-disabled' : ''}`}>
                        <input type="radio" name="ot-swap-to" disabled={e.decision === 'blocked'} checked={toId === a.id} onChange={() => setToId(a.id)} />
                        <span>
                          <b>{a.code}</b> {dayLabel(a.date)}
                          {e.decision === 'blocked' && <span className="note"> · ni mogoče: {e.reasons.join('; ')}</span>}
                          {e.decision === 'review' && <span className="note"> · opozorilo za admina</span>}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {to && <Outcome e={to.e} />}
            </>
          )}
          {from && type === 'takeover' && (
            <Field label="3. Kdo prevzame" hint="Sivo: oseba izmene ne more prevzeti brez kršitve pravil.">
              <select value={counterpartId} onChange={(e) => setCounterpartId(e.target.value)}>
                <option value="">Izberi osebo …</option>
                {takeover.map(({ p, e }) => (
                  <option key={p.id} value={p.id} disabled={e.decision === 'blocked'}>
                    {p.displayName}{e.decision === 'blocked' ? ` – ne more: ${e.reasons.join('; ')}` : e.decision === 'review' ? ' – opozorilo za admina' : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {from && type === 'market' && <p className="note">Izmena {from.code} {dayLabel(from.date)} bo vidna vsem na borzi. Dokler je nihče ne prevzame, ostane tvoja.</p>}
          <Field label="Opomba (neobvezno)">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} />
          </Field>
          <button className="pri" disabled={!complete} onClick={submit}>Oddaj prošnjo</button>
          {!complete && <p className="note">Gumb se odklene, ko so izbrani izmena, vrsta in nasprotna stran.</p>}
          <Feedback result={result} />
        </>
      )}
    </aside>
  );
}

function AdminList({ meId }: { meId: string }) {
  const swaps = useTable('swaps');
  const ctx = useSwapContext();
  const [status, setStatus] = useState<SwapRequest['status'] | 'all'>('waiting_admin');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Result | null>(null);
  const sorted = useMemo(() => [...swaps].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [swaps]);
  const count = (s: SwapRequest['status']) => swaps.filter((x) => x.status === s).length;
  const rows = sorted.filter((s) => status === 'all' || s.status === status);
  return (
    <div>
      <div className="row">
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">vse ({swaps.length})</option>
            {(Object.keys(STATUS) as SwapRequest['status'][]).map((s) => <option key={s} value={s}>{STATUS[s]} ({count(s)})</option>)}
          </select>
        </Field>
      </div>
      <Feedback result={result} />
      {rows.length === 0 && <Empty>Ni prošenj s tem statusom.</Empty>}
      {rows.map((s) => {
        const e = s.status === 'waiting_admin' ? evaluateSwap(s, ctx) : null;
        return (
          <div key={s.id} className={`ot-card${isOpenSwap(s) ? ' ot-open-swap' : ''}`}>
            <div className="row ot-between"><span><b>{TYPE[s.type]}</b> <span className="note">{timeLabel(s.createdAt)}</span></span><StatusBadge s={s} /></div>
            <div>{describeSwap(s)}</div>
            {s.note && <div className="note">Opomba: {s.note}</div>}
            {s.decisionNote && <div className="note">Razlog odločitve: {s.decisionNote}</div>}
            {e && (
              <>
                <div className={e.decision === 'blocked' ? 'red' : ''}>
                  <b>Preverjanje:</b> {e.reasons.length ? e.reasons.join('; ') : 'brez opozoril, pokritost enaka'}
                  {e.decision === 'blocked' && ' (kršitev pravila: potrditev je na odgovornost admina)'}
                </div>
                <div className="row ot-decide">
                  <Field label="Razlog (obvezen pri zavrnitvi)">
                    <input value={reasons[s.id] ?? ''} onChange={(ev) => setReasons({ ...reasons, [s.id]: ev.target.value })} />
                  </Field>
                  <button className="pri" disabled={!e.sim.ok} onClick={() => setResult(adminDecideSwap(meId, s.id, true, reasons[s.id] ?? ''))}>Potrdi menjavo</button>
                  <button onClick={() => setResult(adminDecideSwap(meId, s.id, false, reasons[s.id] ?? ''))}>Zavrni</button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Chronological list of changes of the published schedule, for the HR system. */
export function ChangeLog() {
  const audit = useTable('audit');
  const name = usePersonNames();
  const rows = useMemo(() => audit.filter((a) => a.action === SCHEDULE_CHANGE).sort((a, b) => a.at.localeCompare(b.at)), [audit]);
  const text = rows.map((r) => `${timeLabel(r.at)}  ${r.detail}`).join('\n');
  return (
    <div>
      <p className="note">Vse spremembe objavljenega urnika po vrsti (menjave, prevzemi, bolniške, zamenjave), za prepis v kadrovski sistem. Predstojnik o menjavah ni obveščen.</p>
      {rows.length === 0 ? <Empty>Objavljeni urnik še ni bil spremenjen.</Empty> : (
        <>
          <table className="plain ot-table">
            <thead><tr><th>Kdaj</th><th>Sprememba</th><th>Vpisal</th></tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.id}><td className="ot-nowrap">{timeLabel(r.at)}</td><td>{r.detail}</td><td>{name(r.actorId)}</td></tr>)}
            </tbody>
          </table>
          <h3>Besedilo za kopiranje</h3>
          <CopyText text={text} label="Dnevnik sprememb kot besedilo" />
        </>
      )}
    </div>
  );
}
