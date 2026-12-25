// Admin dashboard: who submitted wishes, reminders, lock/unlock, open requests, per-day summary.
import { useWishRows } from './validWishes';
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { audit, db, useTable } from '@/data/db';
import { addMonths, dayOf, formatDate, formatMonth, isWeekend, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import { isHoliday } from '@/domain/holidays';
import type { Person, YearMonth } from '@/domain/types';
import { collectState, daySummary, daysUntil, submittedShare, wishInfo, type DaySummary } from '@/domain/wishes';
import { findSubmission, KIND_CHANGE_REQUEST, KIND_REMINDER, markSeen, remind, reminderPrefix, setCollecting } from './actions';
import { WishEditor } from './WishEditor';
import { CalendarLegend, CounterPanel, defaultMonth, MonthSelect, SubmissionSummary, usePersonMonth, WishCalendar } from './parts';
import { formatDateTime, today } from './today';
import { isRostered } from '@/domain/persons';

const GROUPS: [string, Person['category'][]][] = [
  ['Specialisti', ['specialist']],
  ['Specializanti', ['specializant', 'rotating_specializant']],
  ['Ostali (sekundariji, gostje, pripravniki)', ['sekundarij', 'guest', 'pripravnik']],
];
type Filter = 'all' | 'missing' | 'done';

export function BoardPage() {
  const { isAdmin, person: me } = useSession();
  const periods = useTable('periods');
  const personsAll = useTable('persons');
  const submissions = useTable('wishSubmissions');
  const wishes = useWishRows();
  const standing = useTable('standingWishes');
  const holidays = useTable('holidays');
  const notifications = useTable('notifications');
  const swaps = useTable('swaps');
  const sickReports = useTable('sickReports');
  const requests = useTable('requests');
  const [picked, setPicked] = useState<YearMonth | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [flash, setFlash] = useState('');
  const month = picked ?? defaultMonth(periods);

  const persons = useMemo(() => personsAll.filter(isRostered), [personsAll]);
  const ids = useMemo(() => persons.map((p) => p.id), [persons]);
  const summary = useMemo(
    () => daySummary(month, ids, wishes, standing, holidays, submissions),
    [month, ids, wishes, standing, holidays, submissions],
  );

  // Privacy: everyone's wishes are shown here, so the page checks the role itself as well.
  if (!isAdmin || !me) return <section><h2>Nadzorna plošča</h2><p>Stran je na voljo samo adminu urnika.</p></section>;

  const period = periods.find((p) => p.month === month);
  const state = collectState(period, today());
  const share = submittedShare(ids, month, submissions);
  const statusOf = (p: Person) => findSubmission(submissions, p.id, month);
  const missing = persons.filter((p) => statusOf(p)?.status !== 'submitted');
  const reminderList = (id: string) => notifications.filter((n) => n.personId === id && n.kind === KIND_REMINDER && n.text.startsWith(reminderPrefix(month)));
  const reminders = (id: string) => reminderList(id).length;
  /** When the last reminder for this person and month was sent (ISO), or null. */
  const lastReminder = (id: string) => reminderList(id).map((n) => n.createdAt).sort().pop() ?? null;
  const allReminders = notifications.filter((n) => n.kind === KIND_REMINDER && n.text.startsWith(reminderPrefix(month)));
  const lastAll = allReminders.map((n) => n.createdAt).sort().pop() ?? null;
  const lastAllCount = lastAll ? allReminders.filter((n) => n.createdAt.slice(0, 16) === lastAll.slice(0, 16)).length : 0;
  const openable = Array.from({ length: 12 }, (_, i) => addMonths(today().slice(0, 7), i)).filter((m) => !periods.some((p) => p.month === m));
  const openMonth = (m: YearMonth) => {
    db.upsert('periods', { id: m, month: m, wishDeadline: `${addMonths(m, -1)}-15`, status: 'collecting' });
    audit(me!.id, 'settings.period.create', `Odprto zbiranje želja za ${formatMonth(m)} (rok 15. prejšnjega meseca)`);
    setPicked(m); setFlash(`Mesec ${formatMonth(m)} je odprt za zbiranje želja. Rok lahko spremeniš v Nastavitve, Obdobja in roki.`);
  };
  const wishCount = (id: string) => wishes.filter((w) => w.personId === id && w.date.startsWith(month)).length;
  const openSwaps = swaps.filter((s) => s.status === 'waiting_counterpart' || s.status === 'waiting_admin').length;
  const openAbsences = sickReports.filter((a) => a.status === 'reported').length + requests.filter((r) => r.status === 'submitted' || r.status === 'in_review').length;
  const changeRequests = notifications.filter((n) => n.kind === KIND_CHANGE_REQUEST && n.personId === me.id && !n.read);
  const left = period ? daysUntil(today(), period.wishDeadline) : null;

  const opened = openId ? persons.find((p) => p.id === openId) : undefined;
  if (opened) return <PersonView person={opened} month={month} onBack={() => setOpenId(null)} />;

  const q = query.trim().toLowerCase();
  const shown = (p: Person) => {
    const done = statusOf(p)?.status === 'submitted';
    if (filter === 'missing' && done) return false;
    if (filter === 'done' && !done) return false;
    return !q || p.displayName.toLowerCase().includes(q);
  };
  const canRemind = !!period && (state === 'open' || state === 'past_deadline');

  return (
    <section className="wi-page wi-board">
      <div className="row wi-head">
        <h2>Nadzorna plošča</h2>
        <MonthSelect month={month} onChange={(m) => { setPicked(m); setFlash(''); }} />
        {openable.length > 0 && (
          <label className="wi-inline">
            <span className="note">Odpri mesec</span>
            <select value="" aria-label="Odpri zbiranje želja za nov mesec" onChange={(e) => { if (e.target.value) openMonth(e.target.value); }}>
              <option value="">＋ izberi mesec …</option>
              {openable.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="wi-tiles">
        <div className="panel">
          <div className="big">{share.pct} %</div>
          <div>oddanih želja: <b>{share.submitted}</b> od {share.total}</div>
          <div className="wi-bar" role="img" aria-label={`Oddanih ${share.pct} odstotkov`}><span style={{ width: `${share.pct}%` }} /></div>
        </div>
        <div className="panel">
          <div className={`big ${left !== null && left <= 2 && state !== 'closed' ? 'red' : ''}`}>{left === null ? '–' : left < 0 ? 0 : left}</div>
          <div>{left === null ? 'ni obdobja' : left < 0 ? `dni do roka (potekel ${formatDate(period!.wishDeadline)})` : `dni do roka (${formatDate(period!.wishDeadline)})`}</div>
        </div>
        <div className={`panel${openSwaps > 0 ? ' board-red' : ''}`}>
          <div className={`big ${openSwaps > 0 ? 'red' : ''}`}>{openSwaps}</div>
          <div>odprtih menjav</div>
          <a href="#menjave" className="note">Odpri menjave</a>
        </div>
        <div className="panel">
          <div className="big">{openAbsences}</div>
          <div>odprtih bolniških in prošenj za odsotnost</div>
          <a href="#odsotnosti" className="note">Odpri odsotnosti</a>
        </div>
      </div>

      <div className="row wi-actions">
        <span className={`badge ${state === 'open' ? '' : 'red'}`}>
          {state === 'open' ? 'Zbiranje je odprto' : state === 'past_deadline' ? 'Rok je potekel' : state === 'locked' ? 'Zbiranje je zaklenjeno' : state === 'closed' ? `Urnik: ${period?.status === 'published' ? 'objavljen' : 'osnutek'}` : 'Ni obdobja'}
        </span>
        {period && (period.status === 'collecting' || period.status === 'locked') && (
          <button type="button" onClick={() => {
            const next = period.status === 'locked' ? 'collecting' : 'locked';
            setCollecting(me.id, period, next);
            setFlash(next === 'locked' ? 'Zbiranje je zaklenjeno. Zaposleni lahko samo zaprosijo za spremembo.' : 'Zbiranje je odklenjeno.');
          }}>{period.status === 'locked' ? 'Odkleni zbiranje' : 'Zakleni zbiranje'}</button>
        )}
        <button type="button" className="pri" disabled={!canRemind || missing.length === 0} onClick={() => {
          remind(me.id, missing, period!);
          setFlash(`Opomnik poslan ${missing.length} osebam, ki še niso oddale, ${formatDateTime(new Date().toISOString())}.`);
        }}>Opomni vse, ki niso oddali ({missing.length})</button>
        {flash && <span className="ok" role="status">{flash}</span>}
      </div>
      <p className="note" role="status">{lastAll ? `Zadnji opomnik za ${formatMonth(month)}: ${formatDateTime(lastAll)} (${lastAllCount} ${lastAllCount === 1 ? 'oseba' : 'oseb'}).` : `Opomnik za ${formatMonth(month)} še ni bil poslan.`}</p>

      {changeRequests.length > 0 && (
        <div className="wi-banner wi-banner-col">
          <b>Prošnje za spremembo želja ({changeRequests.length})</b>
          <ul className="wi-plainlist">{changeRequests.map((n) => <li key={n.id}>{n.text} <span className="note">({formatDateTime(n.createdAt)})</span></li>)}</ul>
        </div>
      )}

      <h3>Oddaje za {formatMonth(month)}</h3>
      <div className="row wi-filter">
        <label className="wi-field wi-grow"><span>Iskanje osebe</span>
          <input type="search" value={query} placeholder="npr. Specialist 12" onChange={(e) => setQuery(e.target.value)} /></label>
        <div className="wi-seg" role="group" aria-label="Filter">
          {([['all', 'Vsi'], ['missing', `Niso oddali (${missing.length})`], ['done', `Oddali (${share.submitted})`]] as [Filter, string][]).map(([f, label]) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{label}</button>
          ))}
        </div>
      </div>

      {GROUPS.map(([title, cats]) => {
        const group = persons.filter((p) => cats.includes(p.category));
        if (!group.length) return null;
        const rows = group.filter(shown);
        const g = submittedShare(group.map((p) => p.id), month, submissions);
        return (
          <div key={title} className="wi-group">
            <h4>{title} <span className="note">oddalo {g.submitted} od {g.total}</span></h4>
            {rows.length === 0 ? <p className="note">Ni zadetkov.</p> : (
              <div className="wi-tablewrap">
                <table className="plain wi-table">
                  <thead><tr><th>Oseba</th><th>Stanje</th><th className="wi-num">Želje</th><th className="wi-num">Opomniki (zadnji)</th><th><span className="wi-vh">Dejanja</span></th></tr></thead>
                  <tbody>
                    {rows.map((p) => {
                      const s = statusOf(p);
                      const done = s?.status === 'submitted';
                      const n = reminders(p.id);
                      return (
                        <tr key={p.id}>
                          <td><b>{p.displayName}</b>{p.employmentPct !== 100 && <span className="note"> · {p.employmentPct} %</span>}{s?.awayWholeMonth && <span className="note"> · ta mesec ga ni</span>}</td>
                          <td>
                            {done ? <span className="badge wi-ok">Oddano</span> : s ? <span className="badge">{s.submittedAt ? 'Ponovno ureja' : 'Osnutek'}</span> : <span className="badge red">Ni oddano</span>}
                            {done && s?.submittedAt && <span className="note"> {formatDateTime(s.submittedAt)}</span>}
                            {done && s?.confirmedAt && <span className="badge wi-ok">Potrjeno</span>}
                            {done && !s?.confirmedAt && s?.seenAt && <span className="badge">Videno</span>}
                          </td>
                          <td className="wi-num">{wishCount(p.id)}</td>
                          <td className="wi-num">{n ? <>{n}<br /><span className="note">{formatDateTime(lastReminder(p.id)!)}</span></> : '–'}</td>
                          <td className="wi-rowact">
                            <button type="button" className="small" onClick={() => { if (done && !s?.seenAt) markSeen(me, p, month); setOpenId(p.id); }} aria-label={`Odpri oddajo: ${p.displayName}`}>Odpri</button>
                            {done && !s?.confirmedAt && <button type="button" className="small" aria-label={`Potrdi želje: ${p.displayName}`}
                              onClick={() => { markSeen(me, p, month, true); setFlash(`Potrjeno: ${p.displayName}. Oseba je dobila obvestilo.`); }}>Potrdi</button>}
                            {!done && <button type="button" className="small" disabled={!canRemind} aria-label={`Opomni: ${p.displayName}`}
                              onClick={() => { remind(me.id, [p], period!); setFlash(`Opomnik poslan: ${p.displayName}, ${formatDateTime(new Date().toISOString())}.`); }}>Opomni</button>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}

      <h3>Želje po dnevih</h3>
      <p className="note">Koliko oseb ne more ali želi delati na posamezen dan (ročne in trajne želje, tudi iz osnutkov; »ta mesec me ni« šteje vsak dan). Zunanja obveznost šteje kot »ne more dan«.</p>
      <SummaryGrid summary={summary} persons={persons} />
    </section>
  );
}

const SUMMARY_ROWS: { key: keyof Omit<DaySummary, 'date'>; label: string; tone: 'no' | 'want' | 'leave' }[] = [
  { key: 'noDay', label: 'Ne more dan', tone: 'no' },
  { key: 'noNight', label: 'Ne more noč', tone: 'no' },
  { key: 'leave', label: 'od tega dopust / SI / bolniška', tone: 'leave' },
  { key: 'wantDay', label: 'Želi dan', tone: 'want' },
  { key: 'wantNight', label: 'Želi noč', tone: 'want' },
];

function SummaryGrid({ summary, persons }: { summary: DaySummary[]; persons: Person[] }) {
  const holidays = useTable('holidays');
  const [pick, setPick] = useState<{ date: string; key: keyof Omit<DaySummary, 'date'> } | null>(null);
  const name = new Map(persons.map((p) => [p.id, p.displayName]));
  const max = Math.max(1, ...summary.flatMap((s) => SUMMARY_ROWS.map((r) => s[r.key].length)));
  const picked = pick ? summary.find((s) => s.date === pick.date) : undefined;
  return (
    <>
      <div className="grid-wrap wi-sumwrap">
        <table className="grid wi-sum">
          <thead>
            <tr>
              <th className="name">Dan</th>
              {summary.map((s) => (
                <th key={s.date} className={`${isWeekend(s.date) ? 'we' : ''} ${isHoliday(s.date, holidays) ? 'hol' : ''}`}>
                  {WEEKDAYS_SHORT[weekday(s.date)]}<br />{dayOf(s.date)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SUMMARY_ROWS.map((r) => (
              <tr key={r.key}>
                <th className="name" scope="row">{r.label}</th>
                {summary.map((s) => {
                  const n = s[r.key].length;
                  const level = n === 0 ? 0 : Math.max(1, Math.ceil((n / max) * 4));
                  const active = pick?.date === s.date && pick.key === r.key;
                  return (
                    <td key={s.date} className={`${isWeekend(s.date) ? 'we' : ''} wi-heat-${r.tone}-${level}`}>
                      {n > 0 && <button type="button" className={`wi-cellbtn ${active ? 'wi-on' : ''}`} aria-pressed={active}
                        aria-label={`${r.label}, ${formatDate(s.date)}: ${n}`} onClick={() => setPick(active ? null : { date: s.date, key: r.key })}>{n}</button>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pick && picked && (
        <p className="wi-detail" aria-live="polite">
          <b>{SUMMARY_ROWS.find((r) => r.key === pick.key)!.label}, {formatDate(pick.date)}:</b>{' '}
          {picked[pick.key].map((id) => name.get(id) ?? id).join(', ')}
        </p>
      )}
    </>
  );
}

/** View of one person's submission for the admin; "Uredi želje" opens the calendar editor in admin mode. */
function PersonView({ person, month, onBack }: { person: Person; month: YearMonth; onBack: () => void }) {
  const submissions = useTable('wishSubmissions');
  const submission = findSubmission(submissions, person.id, month);
  const { effective, standing, holidays } = usePersonMonth(person.id, month);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const notes = effective.filter((w) => w.note || w.type === 'EXT' || w.date === selected);
  if (editing) return <WishEditor person={person} month={month} mode="admin" onClose={() => setEditing(false)} />;
  return (
    <section className="wi-page">
      <div className="row">
        <button type="button" onClick={onBack}>← Nazaj na ploščo</button>
        <button type="button" className="pri" onClick={() => setEditing(true)}>Uredi želje</button>
      </div>
      <div className="row wi-head">
        <h2>{person.displayName}, {formatMonth(month)}</h2>
        {submission?.status === 'submitted'
          ? <span className="badge wi-ok">Oddano {submission.submittedAt ? formatDateTime(submission.submittedAt) : ''}</span>
          : <span className={`badge ${submission ? '' : 'red'}`}>{submission ? 'Osnutek (ni oddano)' : 'Ni oddano'}</span>}
      </div>
      <p className="note">Pregled oddaje. {person.category === 'specialist' ? 'Specialist' : 'Specializant'}, zaposlitev {person.employmentPct} %.</p>
      <div className="two">
        <div>
          {submission?.awayWholeMonth && <p className="wi-banner"><b>Ta mesec ga ni</b> (cel mesec).</p>}
          <WishCalendar month={month} holidays={holidays} effective={effective} standing={standing} readOnly current={selected} onCurrent={setSelected} />
          <CalendarLegend />
          {notes.length > 0 && (
            <ul className="wi-plainlist">
              {notes.map((w) => (
                <li key={`${w.date}${w.wishId ?? w.standingId}`}><b>{formatDate(w.date)}</b>: {wishInfo(w.type).label}
                  {w.label ? `, ${w.label}` : ''}{w.from || w.to ? ` (${w.from ?? ''}–${w.to ?? ''})` : ''}{w.note ? `, ${w.note}` : ''}
                  {` · ${w.priority === 'must' ? 'nujno' : 'zaželeno'}`}{w.source === 'standing' ? ' · trajna želja' : ''}</li>
              ))}
            </ul>
          )}
          <h3>Opomba za admina</h3>
          <SubmissionSummary submission={submission} showNote />
        </div>
        <CounterPanel person={person} month={month} effective={effective} submission={submission} />
      </div>
    </section>
  );
}
