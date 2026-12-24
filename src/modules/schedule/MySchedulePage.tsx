// Employee view: my shifts from the latest published versions of all units. Mobile first.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { addDays, addMonths, dayOf, formatDate, formatMonth, monthDates, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import { handoverFor, myShifts, nextShift, publishedVersions, type MyShift } from '@/domain/mySchedule';
import { shiftTypeMap } from '@/domain/shiftTypes';
import { cellClass } from './shared';
import { today as getToday } from './today';
import { Avatar } from '@/ui/Avatar';
import { PersonalDownloads } from '@/modules/exports/PersonalDownloads';
import { saveFile } from '@/modules/exports/lib/download';
import { buildICalEvents, generateICal, googleCalendarUrl, type ICalEntry } from '@/domain/ical';

const WEEKDAY_FULL = ['ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota', 'nedelja'];

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}
function whenText(today: string, date: string): string {
  const n = daysBetween(today, date);
  return n === 0 ? 'danes' : n === 1 ? 'jutri' : n === 2 ? 'pojutrišnjem' : `čez ${n} dni`;
}
/** Greeting by the time of day, without guessing anybody's gender. */
function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? 'Lahko noč' : h < 10 ? 'Dobro jutro' : h < 18 ? 'Dober dan' : 'Dober večer';
}
const timesText = (s: MyShift) => (s.times ? `${s.times.start}–${s.times.end}` : s.kind === 'absence' ? 'cel dan' : 'čas ni določen');

export function MySchedulePage() {
  const { person } = useSession();
  const today = getToday();
  const versions = useTable('versions');
  const assignments = useTable('assignments');
  const types = useTable('shiftTypes');
  const posts = useTable('posts');
  const holidays = useTable('holidays');
  const persons = useTable('persons');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);

  const published = useMemo(() => publishedVersions(versions), [versions]);
  const shifts = useMemo(
    () => (person ? myShifts(person.id, published, assignments, types, posts, holidays) : []),
    [person, published, assignments, types, posts, holidays],
  );
  const tmap = useMemo(() => shiftTypeMap(types), [types]);
  const nameOf = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);
  const hol = useMemo(() => new Map(holidays.map((h) => [h.date, h.name])), [holidays]);
  const next = nextShift(shifts, today);
  // An absence today (leave, sick leave) is worth one line; a shift today is the "next shift" itself.
  const todayOff = shifts.find((s) => s.date === today && s.kind !== 'shift');
  const inMonth = shifts.filter((s) => s.date.startsWith(month));
  const byDate = useMemo(() => {
    const m = new Map<string, MyShift[]>();
    for (const s of inMonth) m.set(s.date, [...(m.get(s.date) ?? []), s]);
    return m;
  }, [inMonth]);
  const monthPublished = published.some((v) => v.month === month);
  const dates = monthDates(month);
  const lead = weekday(dates[0]);
  const byId = useMemo(() => new Map(persons.map((p) => [p.id, p])), [persons]);
  const allPublished = useMemo(() => {
    const ids = new Set(published.map((v) => v.id));
    return assignments.filter((a) => ids.has(a.versionId));
  }, [published, assignments]);
  const Row = ({ id }: { id: string }) => {
    const p = byId.get(id);
    return <li className="sch-tl-person"><Avatar person={p ?? { displayName: id }} size={30} /><span className="sch-tl-name">{p?.displayName ?? id}</span></li>;
  };
  const Handover = ({ s }: { s: MyShift }) => {
    // Sick leave, leave and days off: none of these properties (decision of 21. 12. 2026).
    if (s.kind !== 'shift') return null;
    const h = handoverFor(s, person?.id ?? '', allPublished, types, holidays);
    const stage = (cls: string, title: string, ids: string[], empty: string) => (
      <li className={`sch-tl-stage ${cls}`}>
        <span className="sch-tl-dot" aria-hidden="true" />
        <h4>{title}</h4>
        {ids.length ? <ul className="sch-tl-people">{ids.map((id) => <Row key={id} id={id} />)}</ul> : <p className="note">{empty}</p>}
      </li>
    );
    return (
      <ol className="sch-tl" aria-label="Prej, zdaj, potem">
        {stage('before', 'Prevzamem od', h.from, 'ni podatka')}
        {stage('now', 'Delam z', h.with, 'sam(a) v izmeni')}
        {stage('after', 'Predam', h.to, 'ni podatka')}
      </ol>
    );
  };
  const [calMsg, setCalMsg] = useState('');
  const gcal = (s: MyShift) => {
    if (s.kind !== 'shift') return null;
    const [ev] = buildICalEvents({ personId: person?.id ?? '', personName: '', entries: [{ date: s.date, code: s.code, versionNumber: 1 }], shiftTypes: types, holidays, now: new Date(0) });
    return ev ? <a className="sch-gcal" href={googleCalendarUrl(ev)} target="_blank" rel="noopener noreferrer" aria-label={`Dodaj izmeno ${formatDate(s.date)} v Google Koledar`}>＋ Google Koledar</a> : null;
  };
  const monthToCalendar = async () => {
    if (!person) return;
    const vById = new Map(published.map((v) => [v.id, v]));
    const entries: ICalEntry[] = allPublished.filter((a) => a.personId === person.id && a.date.startsWith(month))
      .map((a) => ({ date: a.date, code: a.code, versionNumber: vById.get(a.versionId)?.number ?? 1, post: a.post }));
    const text = generateICal({ personId: person.id, personName: person.displayName, entries, shiftTypes: types, holidays, now: new Date() });
    const r = await saveFile(text, `urnik-uc-${month}.ics`, 'text/calendar;charset=utf-8');
    setCalMsg(r.message);
  };
  const withMe = (s: MyShift) => (s.coworkers.length ? s.coworkers.map((id) => nameOf.get(id) ?? id).join(', ') : null);

  if (!person) return <section><h2>Moj urnik</h2><p className="note">Ni prijavljene osebe.</p></section>;
  const soon = shifts.filter((s) => s.date >= today && s !== next).slice(0, 6);
  const upcoming = inMonth.filter((s) => s.date >= today);
  const past = inMonth.filter((s) => s.date < today);

  const item = (s: MyShift) => (
    <li key={`${s.date}${s.code}${s.label}`} id={`schm-${s.date}`} className={`sch-my-item ${picked === s.date ? 'on' : ''} ${s.date === today ? 'today' : ''}`}>
      <div className="sch-my-date">
        <b>{dayOf(s.date)}. {Number(s.date.slice(5, 7))}.</b>
        <span className={hol.has(s.date) ? 'red' : 'note'}>{WEEKDAYS_SHORT[weekday(s.date)]}{hol.has(s.date) ? ', praznik' : ''}</span>
      </div>
      <span className={`sch-chip ${cellClass(tmap.get(s.code))}`}>{s.label}</span>
      <div className="sch-my-info">
        <div><b>{timesText(s)}</b> {s.times?.special && <span className="badge">vikend / praznik</span>}</div>
        <div className="note">{s.name}{s.isNight && s.times ? `, konec ${formatDate(addDays(s.date, 1))}` : ''}</div>
        {withMe(s) && <div className="note">Z mano: {withMe(s)}</div>}
        {gcal(s)}
      </div>
    </li>
  );

  return (
    <section className="sch-my">
      <h2 className="sch-vh">Moj urnik</h2>
      <p className="sch-hello">{greeting()}, {person.firstName}.</p>
      <p className="sch-hello-sub">{next ? (next.date === today ? 'Danes delaš. Tvoja izmena je:' : 'Tvoja naslednja izmena je:') : 'V objavljenih urnikih trenutno nimaš prihodnjih izmen.'}</p>
      {todayOff && <p className="sch-today-note">Danes, {WEEKDAY_FULL[weekday(today)].toLowerCase()}, {formatDate(today)}: <b>{todayOff.label}</b>{hol.has(today) ? <span className="red"> · {hol.get(today)}</span> : null}</p>}

      <div className="panel sch-next">
        <h3 className="sch-vh">Naslednja izmena</h3>
        {next ? (
          <>
            <div className="big">{next.label}</div>
            <p className="sch-next-when"><b>{WEEKDAY_FULL[weekday(next.date)]}, {formatDate(next.date)}</b> ({whenText(today, next.date)})</p>
            <p>{timesText(next)}{next.times?.special ? ' (vikend / praznik)' : ''}, {next.name}</p>
            <Handover s={next} />
            {gcal(next)}
          </>
        ) : <p className="note">V objavljenih urnikih nimaš prihodnjih izmen.</p>}
      </div>

      <div className="panel sch-upcoming">
        <h3>Prihajajoče</h3>
        {soon.length === 0 ? <p className="note">Nimaš prihajajočih izmen v objavljenih urnikih.</p> : (
          <ul className="sch-my-list">{soon.map(item)}</ul>
        )}
      </div>

      <div className="row sch-my-month panel">
        <button type="button" onClick={() => { setMonth(addMonths(month, -1)); setPicked(null); }} aria-label="Prejšnji mesec">‹</button>
        <h3 aria-live="polite">{formatMonth(month)}</h3>
        <button type="button" onClick={() => { setMonth(addMonths(month, 1)); setPicked(null); }} aria-label="Naslednji mesec">›</button>
      </div>
      {monthPublished && (
        <p className="sch-gcal-month">
          <button type="button" onClick={monthToCalendar}>📅 Cel mesec v koledar (.ics)</button>{' '}
          <a href="https://calendar.google.com/calendar/u/0/r/settings/export" target="_blank" rel="noopener noreferrer">Odpri uvoz v Google Koledarju</a>
          {calMsg && <span className="note" role="status"> {calMsg}</span>}
        </p>
      )}
      {!monthPublished && <p className="placeholder">Urnik za {formatMonth(month)} še ni objavljen.</p>}

      {monthPublished && (
        <div className="sch-my-cols">
          <div>
            <div className="sch-cal" role="grid" aria-label={`Koledar, ${formatMonth(month)}`}>
              {WEEKDAYS_SHORT.map((w) => <div key={w} className="sch-cal-head" role="columnheader">{w}</div>)}
              {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} />)}
              {dates.map((d) => {
                const list = byDate.get(d);
                const cls = `sch-cal-day ${d === today ? 'today' : ''} ${weekday(d) >= 5 || hol.has(d) ? 'we' : ''} ${picked === d ? 'on' : ''}`;
                const label = `${formatDate(d)}${hol.has(d) ? `, ${hol.get(d)}` : ''}: ${list ? list.map((s) => `${s.label} ${timesText(s)}`).join(', ') : 'prosto'}`;
                return list ? (
                  <button key={d} type="button" className={cls} aria-label={label} title={label}
                    onClick={() => { setPicked(d); document.getElementById(`schm-${d}`)?.scrollIntoView({ block: 'center' }); }}>
                    <span className={hol.has(d) ? 'red' : ''}>{dayOf(d)}</span>
                    {list.map((s) => <span key={s.code + s.label} className={`sch-chip ${cellClass(tmap.get(s.code))}`}>{s.label.split(' (')[0]}</span>)}
                  </button>
                ) : (
                  <div key={d} className={cls} aria-label={label} title={hol.get(d)}><span className={hol.has(d) ? 'red' : ''}>{dayOf(d)}</span></div>
                );
              })}
            </div>
          </div>
          <div>
            {inMonth.length === 0 && <p className="note">Ta mesec nimaš vpisanih izmen.</p>}
            {upcoming.length > 0 && <div className="panel"><h3>Do konca meseca</h3><ul className="sch-my-list">{upcoming.map(item)}</ul></div>}
            {past.length > 0 && <div className="panel"><h3>Pretekle</h3><ul className="sch-my-list past">{past.map(item)}</ul></div>}
          </div>
        </div>
      )}
      <PersonalDownloads person={person} month={month} />
      <div className="sch-my-foot">
        <a className="btn" href="#moj-mesec">Želje za naslednji mesec → Moje želje</a>
        <a className="btn pri" href="#menjave">⇄ Odpri menjave</a>
      </div>
    </section>
  );
}
