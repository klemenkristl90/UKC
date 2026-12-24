// "Uradni urnik": the published schedule as employees know it from the notice board. Read-only: no editor,
// no coverage rows, no hours or wishes. Shows the latest published version of the chosen unit and month; earlier
// published versions are listed at the bottom and open on request.
import { Avatar } from '@/ui/Avatar';
import { useEffect, useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { dayOf, formatDate, formatMonth, isWeekend, monthDates, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import { sortedPosts } from '@/domain/posts';
import { BOARDS, boardPersons, latestPublished, type Board, type BoardId } from '@/domain/schedule';
import type { Assignment, Person, ShiftType, WorkPost } from '@/domain/types';
import { cellClass, GroupFilter, groupOfCategory, inGroup, type PersonGroup } from './shared';
import { today as getToday } from './today';
import { useRoute } from '@/ui/router';
import { ScheduleChat } from './ScheduleChat';
import { chatScope } from '@/domain/chat';
import { DirectoryPage } from '@/modules/auth/DirectoryPage';

const UNIT_LABEL: Record<BoardId, string> = { EZB: 'EzB in POD', EZP: 'EzP in MK', PRIP: 'Pripravniki' };
const GROUPS: [string, Person['category'][]][] = [
  ['Specialisti', ['specialist']],
  ['Specializanti', ['specializant']],
  ['Gostujoči', ['rotating_specializant', 'sekundarij', 'guest']],
  ['Drugi', ['pripravnik']],
];
const WEEKDAY_FULL = ['ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota', 'nedelja'];
const postClass = (code: string) => (code === 'PRN' ? 'c-night' : code === 'PRP' ? 'c-ezp' : 'c-day');

interface DayInfo { date: string; we: boolean; hol: string | null }

export function OfficialSchedule() {
  const route = useRoute();
  const { person } = useSession();
  const me = person?.id;
  const today = getToday();
  const persons = useTable('persons');
  const versions = useTable('versions');
  const all = useTable('assignments');
  const types = useTable('shiftTypes');
  const allPosts = useTable('posts');
  const holidays = useTable('holidays');

  const [boardId, setBoardId] = useState<BoardId>('EZB');
  const board = BOARDS.find((b) => b.id === boardId)!;
  // Months that have at least one published version (employees never see drafts).
  const months = useMemo(() => [...new Set(versions.filter((v) => v.status === 'published').map((v) => v.month))].sort(), [versions]);
  const [monthPick, setMonth] = useState<string | null>(null);
  const month = monthPick && months.includes(monthPick) ? monthPick : months.includes(today.slice(0, 7)) ? today.slice(0, 7) : months[months.length - 1] ?? today.slice(0, 7);
  const [day, setDay] = useState<string | null>(null);
  const [groupPick, setGroupPick] = useState<PersonGroup | null>(null);
  const group = groupPick ?? groupOfCategory(person?.category);
  const [olderId, setOlderId] = useState<string | null>(null);
  useEffect(() => { setDay(null); setOlderId(null); }, [month, boardId]);

  const latest = latestPublished(versions, month, board.unit);
  const earlier = useMemo(() => versions.filter((v) => v.month === month && v.unit === board.unit && v.status === 'published' && v.id !== latest?.id).sort((a, b) => b.number - a.number), [versions, month, board.unit, latest?.id]);
  const version = earlier.find((v) => v.id === olderId) ?? latest;
  const isOlder = !!version && version.id !== latest?.id;
  // The current month opens with today's column in view.
  useEffect(() => {
    if (month !== today.slice(0, 7)) return;
    const el = document.querySelector<HTMLElement>('.off-grid th.off-today');
    const wrap = el?.closest<HTMLElement>('.off-wrap');
    if (el && wrap && board.layout === 'people' && el.offsetLeft + el.offsetWidth > wrap.scrollLeft + wrap.clientWidth) wrap.scrollLeft = Math.max(0, el.offsetLeft - wrap.clientWidth / 2);
  }, [month, today, board.layout, version?.id, group]);
  const assignments = useMemo(() => (version ? all.filter((a) => a.versionId === version.id) : []), [all, version]);
  const dates = useMemo(() => monthDates(month), [month]);
  const hol = useMemo(() => new Map(holidays.map((h) => [h.date, h.name])), [holidays]);
  const days = useMemo<DayInfo[]>(() => dates.map((d) => ({ date: d, we: isWeekend(d), hol: hol.get(d) ?? null })), [dates, hol]);
  const tmap = useMemo(() => new Map(types.map((t) => [t.code, t])), [types]);
  const names = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);

  const idx = months.indexOf(month);
  const step = (n: number) => { const m = months[idx + n]; if (m) setMonth(m); };

  if (route === 'imenik') return <DirectoryPage />;
  return (
    <section className="off-page">
      <h2>Uradni urnik</h2>
      <p className="note">Objavljeni urnik za branje, kot na oglasni deski. Današnji dan in tvoja vrstica sta vedno označena.</p>
      <div className="sch-units" role="tablist" aria-label="Enota">
        {BOARDS.map((b) => (
          <button key={b.id} type="button" role="tab" aria-selected={boardId === b.id} className={boardId === b.id ? 'on' : ''} onClick={() => setBoardId(b.id)}>{UNIT_LABEL[b.id]}</button>
        ))}
      </div>
      <div className="row off-month">
        <button type="button" className="small" onClick={() => step(-1)} disabled={idx <= 0} aria-label="Prejšnji objavljeni mesec">‹</button>
        <label className="sch-vh" htmlFor="off-month">Mesec</label>
        <select id="off-month" className="small" value={month} onChange={(e) => setMonth(e.target.value)} disabled={!months.length}>
          {!months.includes(month) && <option value={month}>{formatMonth(month)}</option>}
          {months.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
        </select>
        <button type="button" className="small" onClick={() => step(1)} disabled={idx < 0 || idx >= months.length - 1} aria-label="Naslednji objavljeni mesec">›</button>
        <a className="off-org" href="#imenik">👥 Organigram</a>
      </div>

      {!version ? (
        <p className="placeholder">Urnik za {UNIT_LABEL[boardId]}, {formatMonth(month)} še ni objavljen.</p>
      ) : (
        <>
          <div className="off-head" role="group" aria-label="Podatki o urniku">
            <b>Urnik {UNIT_LABEL[boardId]}</b>
            <span>{formatMonth(month)}</span>
            <span className="badge">različica {version.number}</span>
            {version.publishedAt && <span className="note">objavljeno {formatDate(version.publishedAt.slice(0, 10))}</span>}
            {!isOlder && <span className="badge ot-badge-ok">veljavna</span>}
          </div>
          {isOlder && (
            <p className="off-older" role="status">
              Gledaš starejšo različico {version.number}. Velja različica {latest?.number}.{' '}
              <button type="button" className="small pri" onClick={() => setOlderId(null)}>Pokaži veljavno</button>
            </p>
          )}
          {board.layout === 'people'
            ? <PeopleTable board={board} persons={persons} group={group} setGroup={setGroupPick} assignments={assignments} days={days} tmap={tmap} me={me} today={today} day={day} onDay={setDay} />
            : <PostsTable board={board} posts={sortedPosts(allPosts, board.unit)} assignments={assignments} days={days} names={names} me={me} today={today} day={day} onDay={setDay} />}
          <DayList board={board} day={day} assignments={assignments} tmap={tmap} names={names} posts={allPosts} hol={hol} onClose={() => setDay(null)} />
          <Legend assignments={assignments} types={types} layout={board.layout} />
          <ScheduleChat scope={chatScope(month, boardId)} title={`${UNIT_LABEL[boardId]}, ${formatMonth(month)}`} />
          <details className="off-versions">
            <summary>Prejšnje različice ({earlier.length})</summary>
            {earlier.length === 0 ? <p className="note">Za {formatMonth(month)} je bila objavljena samo ena različica.</p> : (
              <ul>
                {latest && (
                  <li>
                    <span><b>Različica {latest.number}</b> <span className="badge ot-badge-ok">veljavna</span>{latest.publishedAt ? `, objavljena ${formatDate(latest.publishedAt.slice(0, 10))}` : ''}</span>
                    {isOlder && <button type="button" className="small" onClick={() => setOlderId(null)}>Pokaži</button>}
                  </li>
                )}
                {earlier.map((v) => (
                  <li key={v.id}>
                    <span><b>Različica {v.number}</b>{v.publishedAt ? `, objavljena ${formatDate(v.publishedAt.slice(0, 10))}` : ''}</span>
                    {v.id === version.id ? <span className="note">prikazana zgoraj</span> : <button type="button" className="small" onClick={() => { setOlderId(v.id); window.scrollTo({ top: 0 }); }}>Pokaži</button>}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      )}
    </section>
  );
}

function DayHead({ d, today, day, onDay }: { d: DayInfo; today: string; day: string | null; onDay: (d: string | null) => void }) {
  return (
    <th scope="col" className={`${d.we ? 'we' : ''} ${d.hol ? 'hol' : ''} ${d.date === today ? 'off-today' : ''} ${d.date === day ? 'off-picked' : ''}`} title={d.hol ?? undefined}>
      <button type="button" className="off-dayb" aria-pressed={d.date === day} aria-label={`Kdo dela ${formatDate(d.date)}`} onClick={() => onDay(d.date === day ? null : d.date)}>
        {WEEKDAYS_SHORT[weekday(d.date)].slice(0, 1)}<br />{dayOf(d.date)}
      </button>
      {d.date === today && <span className="off-todaytag">danes</span>}
    </th>
  );
}

function PeopleTable({ board, persons, group, setGroup, assignments, days, tmap, me, today, day, onDay }: {
  group: PersonGroup; setGroup: (g: PersonGroup) => void;
  board: Board; persons: Person[]; assignments: Assignment[]; days: DayInfo[]; tmap: Map<string, ShiftType>;
  me: string | undefined; today: string; day: string | null; onDay: (d: string | null) => void;
}) {
  const byCell = useMemo(() => new Map(assignments.map((a) => [`${a.personId}|${a.date}`, a])), [assignments]);
  const used = useMemo(() => new Set(assignments.map((a) => a.personId)), [assignments]);
  const rows = useMemo(() => boardPersons(persons, board, assignments.map((a) => a.personId)).filter((p) => used.has(p.id) && inGroup(p, group)), [persons, board, assignments, used, group]);
  const sections = GROUPS.map(([label, cats]) => ({ label, rows: rows.filter((p) => cats.includes(p.category)).sort((a, b) => a.displayName.localeCompare(b.displayName, 'sl')) })).filter((s) => s.rows.length);
  return (
    <>
    <GroupFilter value={group} onChange={setGroup} />
    <div className="grid-wrap off-wrap" tabIndex={0} role="region" aria-label={`Urnik ${UNIT_LABEL[board.id]}, vodoravno drsenje`}>
      <table className="grid off-grid">
        <thead>
          <tr>
            <th className="name" scope="col">Zaposleni</th>
            {days.map((d) => <DayHead key={d.date} d={d} today={today} day={day} onDay={onDay} />)}
          </tr>
        </thead>
        <tbody>
          {sections.map((s) => [
            <tr key={s.label} className="group"><td colSpan={days.length + 1}><span>{s.label}</span></td></tr>,
            ...s.rows.map((p) => (
              <tr key={p.id} className={p.id === me ? 'me' : ''} aria-current={p.id === me ? 'true' : undefined}>
                <th className="name" scope="row"><span className="name-av"><Avatar person={p} size={20} />{p.displayName}{p.id === me ? ' (ti)' : ''}</span></th>
                {days.map((d) => {
                  const a = byCell.get(`${p.id}|${d.date}`);
                  const t = a ? tmap.get(a.code) : undefined;
                  const cls = a ? cellClass(t) || 'sch-c-unknown' : d.we || d.hol ? 'we' : '';
                  return <td key={d.date} className={`${cls} ${d.date === day ? 'off-picked' : ''} ${d.date === today ? 'off-todaycol' : ''}`} title={a ? `${a.code}${t ? `: ${t.name}` : ''}` : undefined}>{a?.code ?? ''}</td>;
                })}
              </tr>
            )),
          ])}
        </tbody>
      </table>
    </div>
    </>
  );
}

function PostsTable({ board, posts, assignments, days, names, me, today, day, onDay }: {
  board: Board; posts: WorkPost[]; assignments: Assignment[]; days: DayInfo[]; names: Map<string, string>;
  me: string | undefined; today: string; day: string | null; onDay: (d: string | null) => void;
}) {
  const byCell = useMemo(() => new Map(assignments.filter((a) => a.post).map((a) => [`${a.date}|${a.post}`, a])), [assignments]);
  const sections = useMemo(() => {
    const out: { section: string; n: number }[] = [];
    for (const p of posts) {
      const last = out[out.length - 1];
      if (last && last.section === p.section) last.n += 1; else out.push({ section: p.section, n: 1 });
    }
    return out;
  }, [posts]);
  if (!posts.length) return <p className="placeholder">Za pripravnike ni določenih delovišč.</p>;
  return (
    <div className="grid-wrap off-wrap" tabIndex={0} role="region" aria-label={`Urnik ${UNIT_LABEL[board.id]}, vodoravno drsenje`}>
      <table className="grid off-grid off-posts">
        <thead>
          <tr>
            <th className="name" rowSpan={2} scope="col">Dan</th>
            {sections.map((s) => <th key={s.section} colSpan={s.n} scope="colgroup">{s.section}</th>)}
          </tr>
          <tr className="off-postrow">
            {posts.map((p) => <th key={p.id} scope="col">{p.label}<br /><span className="note">{p.start && p.end ? `${p.start}–${p.end}` : ''}</span></th>)}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date} className={`${d.we || d.hol ? 'sch-offday' : ''} ${d.date === day ? 'off-picked' : ''} ${d.date === today ? 'off-todayrow' : ''}`} aria-current={d.date === today ? 'date' : undefined}>
              <th className={`name ${d.hol ? 'hol' : ''} ${d.date === today ? 'off-today' : ''}`} scope="row" title={d.hol ?? undefined}>
                <button type="button" className="off-dayb row" aria-pressed={d.date === day} aria-label={`Kdo dela ${formatDate(d.date)}`} onClick={() => onDay(d.date === day ? null : d.date)}>
                  {dayOf(d.date)}. <span className="note">{WEEKDAYS_SHORT[weekday(d.date)]}</span>
                </button>
              </th>
              {posts.map((p) => {
                const a = byCell.get(`${d.date}|${p.id}`);
                return <td key={p.id} className={`${a ? postClass(a.code) : d.we || d.hol ? 'we' : ''} ${a && a.personId === me ? 'off-mine' : ''}`}>{a ? names.get(a.personId) ?? a.personId : ''}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Small "who works this day" list: handy on a phone where the grid is wider than the screen. */
function DayList({ board, day, assignments, tmap, names, posts, hol, onClose }: {
  board: Board; day: string | null; assignments: Assignment[]; tmap: Map<string, ShiftType>; names: Map<string, string>;
  posts: WorkPost[]; hol: Map<string, string>; onClose: () => void;
}) {
  const groups = useMemo(() => {
    if (!day) return [];
    const list = assignments.filter((a) => a.date === day);
    const m = new Map<string, string[]>();
    for (const a of list) {
      const key = board.layout === 'posts' ? (posts.find((p) => p.id === a.post)?.label ?? a.post ?? a.code) : a.code;
      m.set(key, [...(m.get(key) ?? []), names.get(a.personId) ?? a.personId]);
    }
    const order = board.layout === 'posts' ? posts.map((p) => p.label) : [...tmap.keys()];
    return [...m].sort(([x], [y]) => (order.indexOf(x) + 1 || 999) - (order.indexOf(y) + 1 || 999));
  }, [day, assignments, board.layout, posts, tmap, names]);
  if (!day) return null;
  return (
    <div className="panel off-sheet" ref={(el) => { if (el && window.innerWidth >= 720) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }} role="region" aria-label={`Kdo dela ${formatDate(day)}`}>
      <div className="row off-sheet-head">
        <h3>Kdo dela, {WEEKDAY_FULL[weekday(day)]} {formatDate(day)}{hol.has(day) ? <span className="red"> · {hol.get(day)}</span> : null}</h3>
        <button type="button" className="small" onClick={onClose}>Zapri</button>
      </div>
      {groups.length === 0 ? <p className="note">Ta dan ni vpisov.</p> : (
        <ul className="off-who">
          {groups.map(([key, who]) => (
            <li key={key}>
              {board.layout === 'posts' ? <b>{key}</b> : <span className={`sch-chip ${cellClass(tmap.get(key))}`}>{key}</span>}
              <span>{who.join(', ')}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Code legend under the grid: only codes used in this version. */
function Legend({ assignments, types, layout }: { assignments: Assignment[]; types: ShiftType[]; layout: 'people' | 'posts' }) {
  if (layout === 'posts') {
    return (
      <ul className="sch-legend off-legend" aria-label="Legenda">
        <li><i className="c-day off-key" /> dopoldne</li><li><i className="c-ezp off-key" /> popoldne</li><li><i className="c-night off-key" /> noč</li>
        <li><i className="off-key we" /> vikend ali praznik</li><li><i className="off-key off-mine" /> moje ime</li>
      </ul>
    );
  }
  const used = new Set(assignments.map((a) => a.code));
  const list = types.filter((t) => used.has(t.code));
  return (
    <div className="off-legend" role="group" aria-label="Legenda kod">
      <h3>Legenda</h3>
      <ul className="off-codes">
        {list.map((t) => (
          <li key={t.code}>
            <span className={`sch-chip ${cellClass(t)}`}>{t.code}</span>
            <span>{t.name}{t.start && t.end ? `, ${t.start}–${t.end}` : ''}</span>
          </li>
        ))}
      </ul>
      <p className="note">Sivo ozadje v stolpcu: vikend ali praznik (rdeča številka).</p>
    </div>
  );
}
