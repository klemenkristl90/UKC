// Odsotnosti: leave requests, "Zbolel sem", replacement offers, open shifts; admin decisions with coverage impact.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import type { Absence, OpenShift } from '@/domain/types';
import { formatDate } from '@/domain/dates';
import { shiftTypeMap } from '@/domain/shiftTypes';
import { leaveBalance } from '@/domain/stats';
import {
  ABSENCE_LABEL, acceptOffer, assignOpenShift, candidatesFor, closeOpenShift, decideAbsence, declineOffer, impactOf,
  reportSick, requestAbsence, sendOffers, type Result,
} from './actions';
import { today } from './published';
import { CATEGORY_LABEL, dayLabel, Empty, Feedback, Field, signed, timeLabel, usePersonNames, usePublished } from './ui';
import { isRostered } from '@/domain/persons';

const STATUS: Record<Absence['status'], string> = { requested: 'čaka na odobritev', approved: 'odobreno', rejected: 'zavrnjeno' };
const REQUEST_TYPES: Absence['type'][] = ['LD', 'SI', 'ŠD', 'KU', 'OTHER'];

export function AbsencesPage() {
  const { person, isAdmin, hasRole } = useSession();
  if (!person) return <section><h2>Odsotnosti</h2><Empty>Za odsotnosti se prijavi.</Empty></section>;
  // Keyed by person: switching the user resets forms and messages.
  return <Page key={person.id} meId={person.id} isAdmin={isAdmin} staffView={isAdmin || hasRole('secretary')} />;
}

function Page({ meId, isAdmin, staffView }: { meId: string; isAdmin: boolean; staffView: boolean }) {
  const [sickOpenId, setSickOpenId] = useState<string | null>(null);
  return (
    <section className="ot">
      <h2>Odsotnosti in bolniške</h2>
      <Offers meId={meId} />
      <div className="two">
        <div>
          <Sick meId={meId} staffView={staffView} onCreated={setSickOpenId} />
          {sickOpenId && <SickFollowUp openId={sickOpenId} meId={meId} showBalance={staffView} />}
          {isAdmin && <Requests meId={meId} />}
          {staffView && <OpenShifts meId={meId} isAdmin={isAdmin} skipId={sickOpenId} />}
          <MyAbsences meId={meId} />
          {staffView && <AllAbsences showNotes={isAdmin} />}
        </div>
        <div>
          <NewAbsence meId={meId} />
          <LeaveCard meId={meId} />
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

function Sick({ meId, staffView, onCreated }: { meId: string; staffView: boolean; onCreated: (id: string | null) => void }) {
  const { assignments } = usePublished();
  const persons = useTable('persons');
  const types = useTable('shiftTypes');
  const [open, setOpen] = useState(false);
  const [personId, setPersonId] = useState(meId);
  const [shiftId, setShiftId] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const who = staffView ? personId : meId;
  const shifts = useMemo(() => {
    const map = shiftTypeMap(types);
    return assignments.filter((a) => a.personId === who && a.date >= today() && map.get(a.code)?.kind === 'shift').sort((a, b) => a.date.localeCompare(b.date));
  }, [assignments, types, who]);
  const chosen = shifts.find((a) => a.id === shiftId) ?? shifts[0];
  const confirm = () => {
    if (!chosen) return;
    const r = reportSick(meId, who, chosen.date, chosen.code);
    setResult(r);
    if (r.ok) { onCreated(r.id ?? null); setOpen(false); setShiftId(''); }
  };
  return (
    <div className="panel">
      <h3>Bolniška</h3>
      {!open && (
        <div className="row">
          <button className="pri ot-big-btn" onClick={() => { setOpen(true); setResult(null); }}>Zbolel sem</button>
          <span className="note">Izmena dobi oznako BS, sistem takoj predlaga zamenjavo. {staffView && 'Kot tajnica ali admin lahko bolniško vpišeš tudi za drugo osebo.'}</span>
        </div>
      )}
      {open && (
        <div className="ot-card ot-urgent">
          {staffView && (
            <Field label="Kdo je zbolel">
              <select value={personId} onChange={(e) => { setPersonId(e.target.value); setShiftId(''); }}>
                {persons.filter((p) => isRostered(p) || p.id === meId).map((p) => <option key={p.id} value={p.id}>{p.displayName}{p.id === meId ? ' (jaz)' : ''}</option>)}
              </select>
            </Field>
          )}
          {shifts.length === 0 ? <Empty>Oseba v objavljenem urniku nima prihodnjih izmen.</Empty> : (
            <Field label="Katera izmena odpade">
              <select value={chosen?.id ?? ''} onChange={(e) => setShiftId(e.target.value)}>
                {shifts.map((a) => <option key={a.id} value={a.id}>{dayLabel(a.date)} · {a.code}{a.date === today() ? ' (danes)' : ''}</option>)}
              </select>
            </Field>
          )}
          <div className="row">
            <button className="pri" disabled={!chosen} onClick={confirm}>Potrdi bolniško{chosen ? `: ${chosen.code} ${formatDate(chosen.date)}` : ''}</button>
            <button onClick={() => setOpen(false)}>Prekliči</button>
          </div>
          <p className="note">Za več dni bolniške ponovi vnos za vsako izmeno. Razloga ni treba navajati.</p>
        </div>
      )}
      <Feedback result={result} />
    </div>
  );
}

function SickFollowUp({ openId, meId, showBalance }: { openId: string; meId: string; showBalance: boolean }) {
  const o = useTable('openShifts').find((x) => x.id === openId);
  const name = usePersonNames();
  if (!o) return null;
  return (
    <div className="panel">
      <h3>Zamenjava za {o.code} {dayLabel(o.date)}</h3>
      {o.status === 'open'
        ? <Candidates o={o} meId={meId} showBalance={showBalance} />
        : <p className="ot-msg ot-msg-ok">{o.status === 'filled' ? `Izmeno je prevzel(a) ${name(o.filledBy)}.` : 'Izmena je zaprta brez zamenjave.'}</p>}
    </div>
  );
}

/** Ranked replacement candidates with offer sending. Balances are shown to admin and secretary only. */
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

/** Admin: requests waiting for a decision, with the effect on the published schedule. */
function Requests({ meId }: { meId: string }) {
  const absences = useTable('absences');
  const { assignments } = usePublished();
  const name = usePersonNames();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Result | null>(null);
  const rows = absences.filter((a) => a.status === 'requested').sort((a, b) => a.from.localeCompare(b.from));
  const impacts = useMemo(() => new Map(rows.map((a) => [a.id, impactOf(a)])), [absences, assignments]);
  return (
    <div className="panel">
      <h3>Prošnje za odobritev {rows.length > 0 && <span className="badge red">{rows.length}</span>}</h3>
      <Feedback result={result} />
      {rows.length === 0 && <Empty>Nobena prošnja ne čaka.</Empty>}
      {rows.map((a) => {
        const i = impacts.get(a.id);
        return (
          <div key={a.id} className="ot-card">
            <div><b>{name(a.personId)}</b>: {ABSENCE_LABEL[a.type]}, {formatDate(a.from)}–{formatDate(a.to)} <span className="note">oddano {timeLabel(a.createdAt)}</span></div>
            {a.note && <div className="note">Opomba (vidita samo prosilec in admin): {a.note}</div>}
            {i && (
              <div className="ot-impact">
                <b>Vpliv na urnik:</b>{' '}
                {i.dropped.length === 0 ? 'v obdobju nima izmen.' : <>odpadejo izmene {i.dropped.map((d) => `${d.code} ${formatDate(d.date)}`).join(', ')}.</>}
                {i.belowMin.length > 0 && (
                  <ul className="red">
                    {i.belowMin.map((b) => <li key={b.group + b.date}>{b.group} {dayLabel(b.date)}: pokritost {b.before} → {b.after}, minimum {b.min}</li>)}
                  </ul>
                )}
                {i.dropped.length > 0 && i.belowMin.length === 0 && <span className="ok"> Pokritost ostane nad minimumom.</span>}
                {i.unpublishedDays.length > 0 && <div className="note">Dni brez objavljenega urnika: {i.unpublishedDays.length} (upoštevajo se pri pripravi urnika).</div>}
                <div className="note">V urnik se vpiše {i.added.length} dni s kodo {i.added[0]?.code ?? '–'}; odpadle izmene se pokažejo kot odprte izmene.</div>
              </div>
            )}
            <div className="row ot-decide">
              <Field label="Razlog (obvezen pri zavrnitvi)">
                <input value={reasons[a.id] ?? ''} onChange={(e) => setReasons({ ...reasons, [a.id]: e.target.value })} />
              </Field>
              <button className="pri" onClick={() => setResult(decideAbsence(meId, a.id, true, reasons[a.id] ?? ''))}>Odobri</button>
              <button onClick={() => setResult(decideAbsence(meId, a.id, false, reasons[a.id] ?? ''))}>Zavrni</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function NewAbsence({ meId }: { meId: string }) {
  const [type, setType] = useState<Absence['type']>('LD');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const { assignments } = usePublished();
  const valid = !!from && !!to && to >= from && from >= today();
  const preview = useMemo(() => (valid ? impactOf({ personId: meId, type, from, to }) : null), [valid, meId, type, from, to, assignments]);
  const submit = () => {
    const r = requestAbsence(meId, { personId: meId, type, from, to, note });
    setResult(r);
    if (r.ok) { setFrom(''); setTo(''); setNote(''); }
  };
  return (
    <aside className="panel ot-form" aria-labelledby="ot-new-abs">
      <h3 id="ot-new-abs">Nova prošnja za odsotnost</h3>
      <Field label="Vrsta">
        <select value={type} onChange={(e) => setType(e.target.value as Absence['type'])}>
          {REQUEST_TYPES.map((t) => <option key={t} value={t}>{ABSENCE_LABEL[t]}</option>)}
        </select>
      </Field>
      <div className="ot-dates">
        <Field label="Od"><input type="date" value={from} min={today()} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} /></Field>
        <Field label="Do"><input type="date" value={to} min={from || today()} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {from && from < today() && <p className="note red">Datum je v preteklosti (danes je {formatDate(today())}).</p>}
      {from && to && to < from && <p className="note red">Datum "do" je pred datumom "od".</p>}
      <Field label="Opomba (neobvezno)" hint="Vidita jo samo ti in admin.">
        <textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {preview && (
        <p className="note">
          {preview.dropped.length
            ? `V tem obdobju imaš izmene: ${preview.dropped.map((d) => `${d.code} ${formatDate(d.date)}`).join(', ')}. Po odobritvi jih bo treba zapolniti.`
            : 'V tem obdobju nimaš razpisanih izmen.'}
        </p>
      )}
      <button className="pri" disabled={!valid} onClick={submit}>Oddaj prošnjo</button>
      <Feedback result={result} />
    </aside>
  );
}

function LeaveCard({ meId }: { meId: string }) {
  const { assignments } = usePublished();
  const person = useTable('persons').find((p) => p.id === meId);
  if (!person) return null;
  const year = Number(today().slice(0, 4));
  const b = leaveBalance(person, year, assignments.filter((a) => a.personId === meId));
  return (
    <div className="panel">
      <h3>Letni dopust {year}</h3>
      <div className="big">{b.remaining} <span className="ot-unit">dni ostane</span></div>
      <div className="kv">
        <span>Letna kvota{b.quotaAssumed && <> <span className="badge">predpostavka</span></>}</span><b>{b.quota}</b>
        <span>Porabljen (LD v objavljenih urnikih)</span><b>{b.used}</b>
      </div>
      {b.quotaAssumed && <p className="note">Kvota ni vpisana pri osebi: uporabljena je privzeta vrednost {b.quota} dni. Prenos iz prejšnjega leta še ni upoštevan.</p>}
    </div>
  );
}

function AbsenceRow({ a, who, showNote }: { a: Absence; who?: string; showNote: boolean }) {
  return (
    <div className="ot-card">
      <div className="row ot-between">
        <span>{who && <><b>{who}</b>: </>}<b>{ABSENCE_LABEL[a.type]}</b>, {a.from === a.to ? formatDate(a.from) : `${formatDate(a.from)}–${formatDate(a.to)}`}</span>
        <span className={`badge ${a.status === 'requested' ? 'red' : ''} ${a.status === 'approved' ? 'ot-badge-ok' : ''}`}>{STATUS[a.status]}</span>
      </div>
      {showNote && a.note && <div className="note">Opomba: {a.note}</div>}
      {a.decisionNote && <div className="note">Razlog odločitve: {a.decisionNote}</div>}
    </div>
  );
}

function MyAbsences({ meId }: { meId: string }) {
  const absences = useTable('absences');
  const mine = absences.filter((a) => a.personId === meId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="panel">
      <h3>Moje odsotnosti</h3>
      {mine.length === 0 ? <Empty>Nimaš prošenj za odsotnost. Dopust, ki je že v objavljenem urniku, je viden v Statistiki.</Empty>
        : mine.map((a) => <AbsenceRow key={a.id} a={a} showNote />)}
    </div>
  );
}

/** Admin and secretary: all absences. The note (reason) is shown to the admin only. */
function AllAbsences({ showNotes }: { showNotes: boolean }) {
  const absences = useTable('absences');
  const name = usePersonNames();
  const rows = absences.filter((a) => a.status !== 'requested').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!rows.length) return null;
  return (
    <div className="panel">
      <details>
        <summary className="ot-summary">Vse odločene odsotnosti ({rows.length})</summary>
        {rows.map((a) => <AbsenceRow key={a.id} a={a} who={name(a.personId)} showNote={showNotes} />)}
      </details>
    </div>
  );
}
