// Bolniška: unannounced sick leave goes to the admin at once; the schedule changes only after the admin confirms.
// Employee: report days, see the status of own reports. Admin: open reports with ranked candidates, confirm or reject.
// Leave and other absences are not requested here any more (they are entered in the schedule).
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import type { OpenShift, SickReport } from '@/domain/types';
import { formatDate } from '@/domain/dates';
import { isRostered } from '@/domain/persons';
import { SICK_STATUS_LABEL, shiftKey } from '@/domain/sick';
import {
  acceptOffer, assignOpenShift, candidatesFor, closeOpenShift, confirmSick, declineOffer, impactOf, rejectSick, reportSick,
  sendOffers, shiftsInPeriod, withdrawSick, type Result, type SickChoice,
} from './actions';
import { today } from './published';
import { CATEGORY_LABEL, dayLabel, Empty, Feedback, Field, signed, timeLabel, usePersonNames, usePublished } from './ui';

const period = (r: Pick<SickReport, 'from' | 'to'>) => (r.from === r.to ? formatDate(r.from) : `${formatDate(r.from)}–${formatDate(r.to)}`);

/** Route "bolniska"; the old route "odsotnosti" opens the same page. */
export function SickPage() {
  const { person, isAdmin } = useSession();
  if (!person) return <section><h2>Bolniška</h2><Empty>Za prijavo bolniške se prijavi.</Empty></section>;
  // Keyed by person: switching the user resets forms and messages.
  return <Page key={person.id} meId={person.id} isAdmin={isAdmin} />;
}

function Page({ meId, isAdmin }: { meId: string; isAdmin: boolean }) {
  return (
    <section className="ot">
      <h2>Bolniška</h2>
      <Offers meId={meId} />
      <div className="two">
        <div>
          {isAdmin && <OpenReports meId={meId} />}
          {isAdmin && <OpenShifts meId={meId} isAdmin skipId={null} />}
          <MyReports meId={meId} />
          {isAdmin && <AllReports />}
        </div>
        <div>
          <ReportForm meId={meId} staffView={isAdmin} />
        </div>
      </div>
    </section>
  );
}

/** Offers of urgent replacement addressed to me. */
function Offers({ meId }: { meId: string }) {
  const open = useTable('openShifts');
  const [result, setResult] = useState<Result | null>(null);
  const mine = open.filter((o) => o.status === 'open' && o.offeredTo.includes(meId));
  if (!mine.length && !result) return null;
  return (
    <div className="panel">
      <h3>Ponudbe zamenjave zame {mine.length > 0 && <span className="badge red">{mine.length}</span>}</h3>
      <Feedback result={result} />
      {mine.map((o) => (
        <div key={o.id} className="ot-card ot-urgent">
          <div>Lahko prevzameš <b>{o.code}</b> {dayLabel(o.date)}? <span className="note">Prvi, ki sprejme, dobi izmeno.</span></div>
          <div className="row">
            <button className="pri" onClick={() => setResult(acceptOffer(meId, o.id))}>Sprejmem izmeno</button>
            <button onClick={() => setResult(declineOffer(meId, o.id))}>Ne morem</button>
          </div>
        </div>
      ))}
    </div>
  );
}


/** Choose the days first (from – to); the form then lists the person's shifts in that period. */
function ReportForm({ meId, staffView }: { meId: string; staffView: boolean }) {
  const { assignments } = usePublished();
  const persons = useTable('persons');
  const [personId, setPersonId] = useState(meId);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [result, setResult] = useState<Result | null>(null);
  const who = staffView ? personId : meId;
  const valid = !!from && !!to && to >= from && from >= today();
  const shifts = useMemo(() => (valid ? shiftsInPeriod(who, from, to) : []), [valid, who, from, to, assignments]);
  const submit = () => {
    const r = reportSick(meId, who, from, to);
    setResult(r);
    if (r.ok) { setFrom(today()); setTo(today()); }
  };
  return (
    <aside className="panel ot-form" aria-labelledby="ot-new-sick">
      <h3 id="ot-new-sick">Prijavi nenapovedano bolniško</h3>
      <p className="note">Prijava gre takoj adminu. Tvoj urnik se spremeni, ko admin potrdi bolniško in uredi zamenjavo. Razloga ni treba navajati.</p>
      {staffView && (
        <Field label="Kdo je zbolel">
          <select value={personId} onChange={(e) => { setPersonId(e.target.value); setResult(null); }}>
            {persons.filter((p) => isRostered(p) || p.id === meId).map((p) => <option key={p.id} value={p.id}>{p.displayName}{p.id === meId ? ' (jaz)' : ''}</option>)}
          </select>
        </Field>
      )}
      <div className="ot-dates">
        <Field label="Od"><input type="date" value={from} min={today()} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); setResult(null); }} /></Field>
        <Field label="Do"><input type="date" value={to} min={from || today()} onChange={(e) => { setTo(e.target.value); setResult(null); }} /></Field>
      </div>
      {from && from < today() && <p className="note red">Datum je v preteklosti (danes je {formatDate(today())}). Za pretekle dni se obrni na admina.</p>}
      {from && to && to < from && <p className="note red">Datum "do" je pred datumom "od".</p>}
      {valid && (
        <div className="ot-impact" aria-live="polite">
          <b>{staffView && who !== meId ? 'Izmene osebe' : 'Tvoje izmene'} v obdobju:</b>{' '}
          {shifts.length === 0 ? 'ni razpisanih izmen (bolniška se vpiše na delovne dni).' : (
            <ul className="ot-list">{shifts.map((x) => <li key={shiftKey(x)}><b>{x.code}</b> {dayLabel(x.date)}</li>)}</ul>
          )}
        </div>
      )}
      <button className="pri ot-big-btn" disabled={!valid} onClick={submit}>Pošlji prijavo adminu</button>
      <Feedback result={result} />
    </aside>
  );
}

function StatusBadge({ r }: { r: SickReport }) {
  return <span className={`badge ${r.status === 'reported' ? 'red' : ''} ${r.status === 'confirmed' ? 'ot-badge-ok' : ''}`}>{SICK_STATUS_LABEL[r.status]}</span>;
}

function resolutionText(r: SickReport, name: (id: string | undefined) => string): string[] {
  return (r.resolution ?? []).map((x) => {
    const what = `${x.code} ${formatDate(x.date)}`;
    if (x.outcome === 'replaced') return `${what}: izmeno je prevzel(a) ${name(x.replacementId)}`;
    if (x.outcome === 'offered') return `${what}: ponudba poslana (${x.offeredTo?.length ?? 0})`;
    if (x.outcome === 'closed') return `${what}: ostane nezasedena`;
    return `${what}: odprta izmena`;
  });
}

function ReportRow({ r, who, meId }: { r: SickReport; who?: string; meId: string }) {
  const name = usePersonNames();
  const [result, setResult] = useState<Result | null>(null);
  return (
    <div className="ot-card">
      <div className="row ot-between">
        <span>{who && <><b>{who}</b>: </>}bolniška <b>{period(r)}</b> <span className="note">prijavljeno {timeLabel(r.createdAt)}{r.reportedBy !== r.personId ? `, vpisal(a) ${name(r.reportedBy)}` : ''}</span></span>
        <StatusBadge r={r} />
      </div>
      {r.shifts.length > 0 && <div className="note">Izmene: {r.shifts.map((x) => `${x.code} ${formatDate(x.date)}`).join(', ')}</div>}
      {r.status === 'reported' && <div className="note">V tvojem urniku se nič ne spremeni, dokler admin ne potrdi.</div>}
      {r.status === 'confirmed' && resolutionText(r, name).map((t) => <div key={t} className="note">{t}</div>)}
      {r.status === 'confirmed' && r.decidedAt && <div className="note">Potrdil(a) {name(r.decidedBy)}, {timeLabel(r.decidedAt)}. Urnik je spremenjen (BS).</div>}
      {r.decisionNote && <div className="note">{r.status === 'rejected' ? 'Razlog zavrnitve' : 'Opomba'}: {r.decisionNote}</div>}
      {r.status === 'reported' && (r.reportedBy === meId || r.personId === meId) && (
        <div className="row"><button className="small" onClick={() => setResult(withdrawSick(meId, r.id))}>Umakni prijavo</button></div>
      )}
      <Feedback result={result} />
    </div>
  );
}

/** My reports and their state (reported, confirmed, rejected). */
function MyReports({ meId }: { meId: string }) {
  const reports = useTable('sickReports');
  const mine = reports.filter((r) => r.personId === meId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="panel">
      <h3>Moje prijave</h3>
      {mine.length === 0 ? <Empty>Nimaš prijav bolniške.</Empty> : mine.map((r) => <ReportRow key={r.id} r={r} meId={meId} />)}
    </div>
  );
}

function AllReports() {
  const reports = useTable('sickReports');
  const name = usePersonNames();
  const rows = reports.filter((r) => r.status !== 'reported').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!rows.length) return null;
  return (
    <div className="panel">
      <details>
        <summary className="ot-summary">Odločene prijave ({rows.length})</summary>
        {rows.map((r) => <ReportRow key={r.id} r={r} who={name(r.personId)} meId="" />)}
      </details>
    </div>
  );
}

// ---------- admin: open reports ----------

type Mode = 'assign' | 'offer' | 'open' | 'close';
interface ShiftPick { mode: Mode; personId: string; offered: string[] }

/** Admin: reports that wait for a decision, each with its shifts, ranked candidates and the effect on coverage. */
function OpenReports({ meId }: { meId: string }) {
  const reports = useTable('sickReports');
  const rows = reports.filter((r) => r.status === 'reported').sort((a, b) => a.from.localeCompare(b.from) || a.createdAt.localeCompare(b.createdAt));
  // The message lives here: a decided report leaves the list and its card with it.
  const [result, setResult] = useState<Result | null>(null);
  return (
    <div className="panel" id="ot-open-reports">
      <h3>Prijave bolniške, ki čakajo {rows.length > 0 && <span className="badge red">{rows.length}</span>}</h3>
      <Feedback result={result} />
      {rows.length === 0 && <Empty>Nobena prijava ne čaka na potrditev.</Empty>}
      {rows.map((r) => <OpenReport key={r.id} r={r} meId={meId} onResult={setResult} />)}
    </div>
  );
}

function OpenReport({ r, meId, onResult }: { r: SickReport; meId: string; onResult: (r: Result) => void }) {
  const { assignments } = usePublished();
  const persons = useTable('persons');
  const name = usePersonNames();
  const byId = useMemo(() => new Map(persons.map((p) => [p.id, p])), [persons]);
  const impact = useMemo(() => impactOf({ personId: r.personId, type: 'BS', from: r.from, to: r.to }), [r, assignments]);
  const ranked = useMemo(() => new Map(impact.dropped.map((a) => [shiftKey(a), candidatesFor({ date: a.date, code: a.code, fromPersonId: r.personId })])), [impact, persons]);
  const [picks, setPicks] = useState<Record<string, ShiftPick>>({});
  const [reason, setReason] = useState('');
  const pickFor = (key: string): ShiftPick => {
    if (picks[key]) return picks[key];
    const eligible = (ranked.get(key) ?? []).filter((c) => c.eligible);
    return eligible.length ? { mode: 'assign', personId: eligible[0].personId, offered: [] } : { mode: 'open', personId: '', offered: [] };
  };
  const setPick = (key: string, patch: Partial<ShiftPick>) => setPicks({ ...picks, [key]: { ...pickFor(key), ...patch } });
  const choices = (): Record<string, SickChoice> => Object.fromEntries(impact.dropped.map((a) => {
    const key = shiftKey(a), p = pickFor(key);
    const c: SickChoice = p.mode === 'assign' && p.personId ? { kind: 'assign', personId: p.personId }
      : p.mode === 'offer' && p.offered.length ? { kind: 'offer', personIds: p.offered }
      : p.mode === 'close' ? { kind: 'close' } : { kind: 'open' };
    return [key, c];
  }));
  return (
    <div className="ot-card ot-urgent">
      <div className="row ot-between">
        <span><b>{name(r.personId)}</b>: bolniška {period(r)} <span className="note">prijavljeno {timeLabel(r.createdAt)}{r.reportedBy !== r.personId ? `, vpisal(a) ${name(r.reportedBy)}` : ''}</span></span>
        <StatusBadge r={r} />
      </div>
      <p className="note">
        Po potrditvi dobi {name(r.personId)} v urniku BS za {impact.added.length} {impact.added.length === 1 ? 'dan' : 'dni'}; izmena izbranega kandidata se vpiše hkrati.
        Saldo ur kandidatov vidi samo admin.
      </p>
      {impact.dropped.length === 0 && <Empty>V obdobju ni razpisanih izmen, vpiše se samo BS.</Empty>}
      {impact.dropped.map((a) => {
        const key = shiftKey(a);
        const p = pickFor(key);
        const list = ranked.get(key) ?? [];
        const eligible = list.filter((c) => c.eligible);
        const below = impact.belowMin.filter((b) => b.date === a.date);
        return (
          <fieldset key={key} className="ot-fieldset ot-shiftpick">
            <legend className="ot-label"><b>{a.code}</b> {dayLabel(a.date)}</legend>
            {below.map((b) => <p key={b.group} className="note red">Pokritost {b.group}: {b.before} → {b.after}, minimum {b.min}.</p>)}
            <div className="ot-modes" role="radiogroup" aria-label={`Zamenjava za ${a.code} ${formatDate(a.date)}`}>
              {([['assign', 'Dodeli osebi'], ['offer', 'Ponudi več osebam'], ['open', 'Pusti odprto'], ['close', 'Brez zamenjave']] as [Mode, string][]).map(([m, t]) => (
                <label key={m} className="ot-radio">
                  <input type="radio" name={`mode-${r.id}-${key}`} checked={p.mode === m} onChange={() => setPick(key, { mode: m })} disabled={(m === 'assign' || m === 'offer') && eligible.length === 0} />
                  <span>{t}</span>
                </label>
              ))}
            </div>
            {p.mode === 'assign' && (
              <Field label="Kandidat (razvrščeni po primernosti)">
                <select value={p.personId} onChange={(e) => setPick(key, { personId: e.target.value })}>
                  {eligible.slice(0, 15).map((c, i) => {
                    const pr = byId.get(c.personId);
                    return <option key={c.personId} value={c.personId}>{i + 1}. {pr?.displayName}{pr ? `, ${CATEGORY_LABEL[pr.category]}` : ''} · saldo {signed(c.balance)} h</option>;
                  })}
                </select>
              </Field>
            )}
            {p.mode === 'offer' && (
              <div className="ot-options">
                {eligible.slice(0, 10).map((c) => (
                  <label key={c.personId} className="ot-check">
                    <input type="checkbox" checked={p.offered.includes(c.personId)}
                      onChange={() => setPick(key, { offered: p.offered.includes(c.personId) ? p.offered.filter((x) => x !== c.personId) : [...p.offered, c.personId] })} />
                    <span>{byId.get(c.personId)?.displayName} <span className="note">saldo {signed(c.balance)} h</span></span>
                  </label>
                ))}
                <p className="note">Prvi, ki sprejme, dobi izmeno.</p>
              </div>
            )}
            {p.mode === 'open' && <p className="note">Izmena ostane med odprtimi izmenami; kandidata določiš pozneje.</p>}
            {p.mode === 'close' && <p className="note">Izmena ostane nezasedena (brez zamenjave).</p>}
            {eligible.length === 0 && <p className="note red">Nihče ni primeren brez kršitve pravil: {list.slice(0, 3).map((c) => `${byId.get(c.personId)?.displayName} (${c.blockers[0]})`).join('; ')}.</p>}
          </fieldset>
        );
      })}
      {impact.unpublishedDays.length > 0 && <p className="note">Dni brez objavljenega urnika: {impact.unpublishedDays.length} (BS se tam ne vpiše).</p>}
      <div className="row ot-decide">
        <Field label="Razlog (obvezen pri zavrnitvi)"><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <button className="pri" onClick={() => onResult(confirmSick(meId, r.id, choices(), ''))}>Potrdi bolniško</button>
        <button onClick={() => onResult(rejectSick(meId, r.id, reason))}>Zavrni</button>
      </div>
      
    </div>
  );
}


/** Ranked replacement candidates with offer sending. Balances are shown to the admin only. */
function Candidates({ o, meId, showBalance, canAssign }: { o: OpenShift; meId: string; showBalance: boolean; canAssign?: boolean }) {
  // Re-rank whenever the schedule changes.
  const { assignments } = usePublished();
  const persons = useTable('persons');
  const ranked = useMemo(() => candidatesFor(o), [o.id, assignments, persons]);
  const eligible = ranked.filter((c) => c.eligible);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const byId = useMemo(() => new Map(persons.map((p) => [p.id, p])), [persons]);
  // Default: the five most suitable who have not received the offer yet.
  const selected = picked ?? eligible.filter((c) => !o.offeredTo.includes(c.personId)).slice(0, 5).map((c) => c.personId);
  const toggle = (id: string) => setPicked(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const TOP = 10;
  const rows = showAll ? ranked : eligible.slice(0, TOP);
  return (
    <div>
      <p className="note">
        Primernih: {eligible.length} od {ranked.length}. Vrstni red: prosti ta dan in brez kršitve počitka, ista kategorija, nato najnižji saldo ur.
        {o.offeredTo.length > 0 && ` Ponudbo je že dobilo: ${o.offeredTo.length}.`}
      </p>
      <div className="ot-scroll">
        <table className="plain ot-table">
          <thead><tr><th>Ponudi</th><th>Oseba</th><th>Kategorija</th>{showBalance && <th>Saldo ur</th>}<th>Opomba</th>{canAssign && <th />}</tr></thead>
          <tbody>
            {rows.map((c, i) => {
              const p = byId.get(c.personId);
              const offered = o.offeredTo.includes(c.personId);
              return (
                <tr key={c.personId} className={c.eligible ? '' : 'ot-muted'}>
                  <td>
                    <label className="ot-check">
                      <input type="checkbox" disabled={!c.eligible || offered} checked={offered || selected.includes(c.personId)} onChange={() => toggle(c.personId)} />
                      <span className="ot-sr">Ponudi osebi {p?.displayName}</span>
                    </label>
                  </td>
                  <td>{c.eligible && <span className="note">{i + 1}. </span>}{p?.displayName}</td>
                  <td>{p ? CATEGORY_LABEL[p.category] : ''}{p && !p.independent ? ', nesamostojen' : ''}</td>
                  {showBalance && <td className={c.balance < 0 ? 'red' : ''}>{signed(c.balance)} h</td>}
                  <td>{offered ? 'ponudba poslana' : c.eligible ? 'primeren' : c.blockers.join('; ')}</td>
                  {canAssign && <td>{c.eligible && <button className="small" onClick={() => setResult(assignOpenShift(meId, o.id, c.personId))}>Dodeli</button>}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {eligible.length === 0 && <Empty>Nihče ni primeren brez kršitve pravil. Poglej vse osebe z razlogi in se dogovori osebno.</Empty>}
      <div className="row">
        <button className="pri" disabled={!selected.length} onClick={() => { setResult(sendOffers(meId, o.id, selected)); setPicked([]); }}>Pošlji ponudbo izbranim ({selected.length})</button>
        <button onClick={() => setShowAll(!showAll)}>{showAll ? `Pokaži samo prvih ${TOP} primernih` : `Pokaži vse (${ranked.length}), tudi neprimerne`}</button>
      </div>
      <p className="note">Demo: ponudba je obvestilo v aplikaciji. Potisno obvestilo na telefon še ni vključeno.</p>
      <Feedback result={result} />
    </div>
  );
}

function OpenShifts({ meId, isAdmin, skipId }: { meId: string; isAdmin: boolean; skipId: string | null }) {
  const open = useTable('openShifts');
  const name = usePersonNames();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const rows = open.filter((o) => o.status === 'open' && o.id !== skipId).sort((a, b) => a.date.localeCompare(b.date));
  const done = open.filter((o) => o.status === 'filled').sort((a, b) => (b.filledAt ?? '').localeCompare(a.filledAt ?? ''));
  return (
    <div className="panel">
      <h3>Odprte izmene (luknje) {rows.length > 0 && <span className="badge red">{rows.length}</span>}</h3>
      <Feedback result={result} />
      {rows.length === 0 && <Empty>Ni odprtih izmen brez zamenjave.</Empty>}
      {rows.map((o) => (
        <div key={o.id} className="ot-card ot-urgent">
          <div className="row ot-between">
            <span><b>{o.code}</b> {dayLabel(o.date)} <span className="note">odpadel: {name(o.fromPersonId)} ({o.reason === 'sick' ? 'BS' : 'odsotnost'}) · ponudb: {o.offeredTo.length}</span></span>
            <span className="row">
              <button className="small" aria-expanded={expanded === o.id} onClick={() => setExpanded(expanded === o.id ? null : o.id)}>{expanded === o.id ? 'Skrij kandidate' : 'Kandidati'}</button>
              {isAdmin && <button className="small" onClick={() => setResult(closeOpenShift(meId, o.id))}>Zapri brez zamenjave</button>}
            </span>
          </div>
          {expanded === o.id && <Candidates o={o} meId={meId} showBalance canAssign={isAdmin} />}
        </div>
      ))}
      {done.length > 0 && (
        <details>
          <summary className="ot-summary">Zapolnjene ({done.length})</summary>
          <ul>{done.map((o) => <li key={o.id}>{o.code} {formatDate(o.date)}: {name(o.filledBy)} namesto: {name(o.fromPersonId)}</li>)}</ul>
        </details>
      )}
    </div>
  );
}