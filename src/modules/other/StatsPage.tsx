// Statistika: my numbers per month (the whole month of one person) and per year with an anonymous category comparison;
// fairness overview for admin and head.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { formatDate, formatMonth } from '@/domain/dates';
import { defaultStatsMonth, personFacts } from '@/domain/stats';
import { elsewhereHours } from '@/domain/hours';
import { MonthView } from './StatsMonth';
import { StatusPanel, useBalanceVisible } from './StatusPanel';
import {
  DEFAULT_OUTLIER_FACTOR, fairness, FAIRNESS_METRICS, leaveBalance, OUTLIER_MIN_COUNT, personPeriodStats,
  type FairnessMetric, type FairnessRow,
} from '@/domain/stats';
import type { Person, PersonCategory } from '@/domain/types';
import { isRostered } from '@/domain/persons';
import { publishedMonths, today } from './published';
import { CATEGORY_LABEL, Empty, Field, num, Segments, signed, usePublished } from './ui';

export const METRIC_LABEL: Record<FairnessMetric, string> = { nights: 'Nočne', weekendShifts: 'Vikendi', holidayShifts: 'Prazniki' };
export const UNIT_LABEL: Record<string, string> = { EZB: 'EzB', EZP: 'EzP', MK: 'MK', POD: 'Opazovalnica', PRIP: 'Pripravniki', '–': 'Brez enote (ADM, V …)' };
const WEEKDAY_NAMES = ['ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota', 'nedelja'];
const ABSENCE_COLS = ['LD', 'BS', 'SI', 'ŠD', 'KU'];

export function StatsPage() {
  const { person, isAdmin, hasRole } = useSession();
  const [view, setView] = useState<'me' | 'fair'>('me');
  if (!person) return <section><h2>Statistika</h2><Empty>Za statistiko se prijavi.</Empty></section>;
  const seesAll = isAdmin || hasRole('head');
  // Balance of other people: superadmin only (decision of 21. 12. 2026). Head sees the fairness table without it.
  const seesBalance = isAdmin;
  const current = seesAll ? view : 'me';
  return (
    <section className="ot">
      <div className="row ot-head">
        <h2>{current === 'me' ? 'Statistika' : 'Pregled pravičnosti'}</h2>
        {seesAll && <Segments label="Pogled" value={current} onChange={setView} options={[['me', 'Po osebi'], ['fair', 'Pregled pravičnosti']]} />}
      </div>
      {current === 'me' ? <Personal key={person.id} me={person} canPick={isAdmin} /> : <Fairness showBalance={seesBalance} />}
    </section>
  );
}

function useYears() {
  const { versions } = usePublished();
  const years = useMemo(() => [...new Set(publishedMonths(versions).map((m) => Number(m.slice(0, 4))))].sort(), [versions]);
  return { versions, years };
}

function Personal({ me, canPick }: { me: Person; canPick: boolean }) {
  const persons = useTable('persons');
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const { assignments } = usePublished();
  const { versions, years } = useYears();
  const thisYear = Number(today().slice(0, 4));
  const [year, setYear] = useState(years.includes(thisYear) ? thisYear : years[years.length - 1] ?? thisYear);
  const [personId, setPersonId] = useState(me.id);
  const person = (canPick && persons.find((p) => p.id === personId)) || me;
  const seeBalance = useBalanceVisible(person);
  const months = useMemo(() => publishedMonths(versions, year), [versions, year]);
  const mine = useMemo(() => assignments.filter((a) => a.personId === person.id), [assignments, person.id]);
  const [mode, setMode] = useState<'month' | 'year'>('month');
  const allMonths = useMemo(() => publishedMonths(versions), [versions]);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  // Opens on the current month when it is published (December 2026 in the demo), else the latest published month before it.
  const month = pickedMonth && allMonths.includes(pickedMonth) ? pickedMonth
    : defaultStatsMonth(allMonths, today().slice(0, 7), (m) => mine.some((a) => a.date.startsWith(m))) ?? '';
  const adjustments = useTable('timeAdjustments');
  const elsewhere = useMemo(() => new Map(months.map((m) => [m, elsewhereHours(adjustments, person.id, m)])), [months, adjustments, person.id]);
  const stats = useMemo(() => personPeriodStats(person, months, mine, types, holidays, elsewhere), [person, months, mine, types, holidays, elsewhere]);
  const fair = useMemo(() => fairness(persons, months, assignments, types, holidays), [persons, months, assignments, types, holidays]);
  const myRow = fair.rows.find((r) => r.personId === person.id);
  const avg = fair.averages.find((a) => a.category === person.category);
  const leave = leaveBalance(person, year, mine);
  const t = stats.total;
  const periodAll = useMemo(() => assignments.filter((a) => months.some((m) => a.date.startsWith(m))), [assignments, months]);
  const facts = useMemo(() => personFacts(person.id, periodAll, types), [person.id, periodAll, types]);
  const nameOf = (id: string) => persons.find((p) => p.id === id)?.displayName ?? id;
  const maxAbs = Math.max(1, ...stats.months.map((m) => Math.abs(m.balance)));
  const maxShifts = Math.max(1, ...stats.months.map((m) => m.shifts));

  if (mode === 'year' && !months.length) return <Empty>Za leto {year} še ni objavljenega urnika.</Empty>;
  if (!allMonths.length) return <Empty>Ni objavljenih urnikov.</Empty>;
  return (
    <div>
      <StatusPanel person={person} />
      <div className="row ot-filters">
        <Segments label="Obdobje" value={mode} onChange={setMode} options={[['month', 'Mesec'], ['year', 'Leto']]} />
        {canPick && (
          <Field label="Oseba">
            <select value={person.id} onChange={(e) => setPersonId(e.target.value)}>
              {persons.filter((p) => isRostered(p) || p.id === me.id).map((p) => <option key={p.id} value={p.id}>{p.displayName}{p.id === me.id ? ' (jaz)' : ''}</option>)}
            </select>
          </Field>
        )}
        {mode === 'year' ? (
          <Field label="Leto">
            <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Mesec">
            <select value={month} onChange={(e) => setPickedMonth(e.target.value)}>
              {allMonths.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
            </select>
          </Field>
        )}
        <p className="note ot-grow">
          {person.displayName}, {CATEGORY_LABEL[person.category]}, {person.employmentPct} % zaposlitve.
          {mode === 'year' && <> Upoštevani so objavljeni urniki: {months.map(formatMonth).join(', ')} ({months.length} od 12 mesecev).</>}
        </p>
      </div>
      {mode === 'month' && <MonthView person={person} month={month} isMe={person.id === me.id} />}
      {mode === 'year' && <>

      <div className="ot-tiles">
        <Tile label="Ure" value={num(t.hours)} sub={`obveza ${num(t.obligation)} h`} />
        {seeBalance && <Tile label="Saldo ur" value={`${signed(t.balance)}`} sub={t.elsewhere ? `ure + ${t.elsewhere} h drugje − obveza` : 'ure − obveza'} bad={t.balance < 0} />}
        <Tile label="Nočne" value={String(t.nights)} sub={`od ${t.shifts} izmen`} />
        <Tile label="Vikendi" value={String(t.weekendShifts)} sub="izmene v soboto ali nedeljo" />
        <Tile label="Prazniki" value={String(t.holidayShifts)} sub="izmene na praznik" />
        <Tile label="Dopust" value={String(leave.remaining)} sub={`ostane od ${leave.available} dni${leave.carryOver ? ` (dodeljeno ${leave.quota} + ostalo ${leave.carryOver})` : ''}${leave.quotaAssumed ? ' (predpostavka)' : ''}`} />
      </div>

      <div className="panel">
        <h3>Zanimivosti {year}</h3>
        <div className="facts">
          <div className="fact"><span className="note">Dni z izmeno</span><b>{facts.workDays}</b></div>
          <div className="fact"><span className="note">Najdaljši niz zaporednih izmen</span><b>{facts.longestStreak ? `${facts.longestStreak.days} dni` : '–'}</b>{facts.longestStreak && <span className="note">od {formatDate(facts.longestStreak.from)}</span>}</div>
          <div className="fact"><span className="note">Najbolj zasedeni dan v tednu</span><b>{facts.busiestWeekday ? WEEKDAY_NAMES[facts.busiestWeekday.weekday] : '–'}</b>{facts.busiestWeekday && <span className="note">{facts.busiestWeekday.count} izmen</span>}</div>
          <div className="fact"><span className="note">Najpogostejša izmena</span><b>{facts.topCode?.code ?? '–'}</b>{facts.topCode && <span className="note">{facts.topCode.count}×</span>}</div>
          <div className="fact"><span className="note">Delež nočnih izmen</span><b>{facts.nightShare} %</b></div>
          <div className="fact"><span className="note">Vikendi brez izmene</span><b>{facts.freeWeekends}</b></div>
          <div className="fact"><span className="note">Najbolj delaven mesec</span><b>{facts.busiestMonth ? formatMonth(facts.busiestMonth.month).replace(/ \d{4}$/, '') : '–'}</b>{facts.busiestMonth && <span className="note">{facts.busiestMonth.count} izmen</span>}</div>
          <div className="fact"><span className="note">Povprečno izmen na mesec</span><b>{String(facts.perMonth).replace('.', ',')}</b></div>
          <div className="fact"><span className="note">Najdaljši premor med izmenama</span><b>{facts.longestBreak ? `${facts.longestBreak.days} dni` : '–'}</b>{facts.longestBreak && <span className="note">od {formatDate(facts.longestBreak.from)}</span>}</div>
          <div className="fact"><span className="note">Najredkejši dan v tednu</span><b>{facts.quietestWeekday ? WEEKDAY_NAMES[facts.quietestWeekday.weekday] : '–'}</b>{facts.quietestWeekday && <span className="note">{facts.quietestWeekday.count} izmen</span>}</div>
          <div className="fact"><span className="note">Različnih sodelavcev v izmeni</span><b>{facts.distinctCoworkers}</b></div>
        </div>
        {facts.topCoworkers.length > 0 && (
          <div className="podium" aria-label="S kom si največkrat delal(a)">
            <h4>S kom si največkrat v isti izmeni</h4>
            <ol>
              {facts.topCoworkers.map((c, i) => (
                <li key={c.personId}><span className="podium-rank">{i + 1}.</span><b>{nameOf(c.personId)}</b><span className="note">{c.count} skupnih izmen</span></li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <div className="panel">
        <h3>Izmene po mesecih</h3>
        <p className="note">Dnevne in nočne izmene vsak mesec, da lahko mesece primerjaš med sabo.</p>
        <div className="mix" role="img" aria-label={`Izmene po mesecih: ${stats.months.map((m) => `${formatMonth(m.month)} ${m.shifts - m.nights} dnevnih, ${m.nights} nočnih`).join('; ')}`}>
          {stats.months.map((m) => (
            <div key={m.month} className="mix-col" title={`${formatMonth(m.month)}: ${m.shifts - m.nights} dnevnih, ${m.nights} nočnih, ${m.weekendShifts} ob vikendih`}>
              <span className="mix-n">{m.shifts}</span>
              <div className="mix-bar" style={{ height: `${Math.max(2, (m.shifts / maxShifts) * 96)}px` }}>
                <i className="mix-night" style={{ height: `${m.shifts ? (m.nights / m.shifts) * 100 : 0}%` }} />
              </div>
              <button type="button" className="mix-month" onClick={() => { setPickedMonth(m.month); setMode('month'); }} aria-label={`Odpri ${formatMonth(m.month)}`}>{formatMonth(m.month).slice(0, 3)}</button>
            </div>
          ))}
        </div>
        <p className="mix-legend"><span><i className="mix-day" /> dnevne</span><span><i className="mix-night" /> nočne</span><span className="note">Klik na mesec odpre vse izmene tega meseca.</span></p>
      </div>

      {seeBalance && <div className="panel">
        <h3>Saldo ur po mesecih</h3>
        <div className="trend" role="img" aria-label={`Saldo po mesecih: ${stats.months.map((m) => `${formatMonth(m.month)} ${signed(m.balance)} h`).join('; ')}`}>
          {stats.months.map((m) => (
            <div key={m.month} className="col" title={`${formatMonth(m.month)}: ${signed(m.balance)} h`}>
              <span>{signed(Math.round(m.balance))}</span>
              <div className={`bar ${m.balance < 0 ? 'neg' : ''}`} style={{ height: `${Math.max(4, (Math.abs(m.balance) / maxAbs) * 70)}px` }} />
              <span className="note">{formatMonth(m.month).slice(0, 3)}</span>
            </div>
          ))}
        </div>
      </div>}

      <div className="two">
        <div>
          <div className="panel">
            <h3>Po mesecih</h3>
            <div className="ot-scroll">
              <table className="plain ot-table ot-num ot-months">
                <thead>
                  <tr><th>Mesec</th><th>Izmene</th><th>Ure</th><th>Obveza</th><th>Saldo</th><th>Nočne</th><th>Vikendi</th><th>Prazniki</th>
                    {ABSENCE_COLS.map((c) => <th key={c}>{c}</th>)}</tr>
                </thead>
                <tbody>
                  {stats.months.map((m) => (
                    <tr key={m.month}>
                      <td>{formatMonth(m.month)}</td><td>{m.shifts}</td><td>{num(m.hours)}</td><td>{num(m.obligation)}</td>
                      <td className={m.balance < 0 ? 'red' : ''}>{signed(m.balance)}</td><td>{m.nights}</td><td>{m.weekendShifts}</td><td>{m.holidayShifts}</td>
                      {ABSENCE_COLS.map((c) => <td key={c}>{m.absences[c] ?? 0}</td>)}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Skupaj {year}</td><td>{t.shifts}</td><td>{num(t.hours)}</td><td>{num(t.obligation)}</td>
                    <td className={t.balance < 0 ? 'red' : ''}>{signed(t.balance)}</td><td>{t.nights}</td><td>{t.weekendShifts}</td><td>{t.holidayShifts}</td>
                    {ABSENCE_COLS.map((c) => <td key={c}>{t.absences[c] ?? 0}</td>)}
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="note">Vsaka izmena šteje 12 ur, vsak dan odsotnosti 8 ur; obveza = delovni dnevi × 8 h × delež zaposlitve. LD, BS, SI, ŠD, KU so dnevi odsotnosti v urniku.</p>
            {t.unknownCodes.length > 0 && <p className="note red">Neznane kode v urniku (niso štete): {[...new Set(t.unknownCodes)].join(', ')}</p>}
          </div>

          <div className="panel">
            <h3>Primerjava s povprečjem kategorije</h3>
            {myRow && avg && avg.n > 1 ? (
              <>
                <div className="ot-scroll"><CompareChart me={myRow} avg={avg.norm} who={person.id === me.id ? 'Jaz' : person.displayName} /></div>
                <p className="note">
                  Povprečje: {CATEGORY_LABEL[person.category]}, n = {avg.n} oseb z vsaj eno izmeno v obdobju, brez imen.
                  Vse vrednosti so preračunane na 100 % zaposlitve (število ÷ delež zaposlitve), da so primerljive.
                  Povprečni saldo kategorije: {signed(avg.balance)} h, {person.id === me.id ? 'moj' : 'izbrane osebe'}: {signed(t.balance)} h.
                </p>
              </>
            ) : <Empty>Premalo oseb v kategoriji za anonimno primerjavo (n = {avg?.n ?? 0}).</Empty>}
          </div>
        </div>

        <div>
          <div className="panel">
            <h3>Dnevi po enotah</h3>
            {Object.keys(t.byUnit).length === 0 ? <Empty>Ni izmen.</Empty> : (
              <div className="kv">
                {Object.entries(t.byUnit).sort((a, b) => b[1] - a[1]).map(([u, n]) => [<span key={u}>{UNIT_LABEL[u] ?? u}</span>, <b key={`${u}n`}>{n}</b>])}
              </div>
            )}
          </div>
          <div className="panel">
            <h3>Odsotnosti {year}</h3>
            <div className="kv">
              <span>Letni dopust: {leave.carryOver ? 'dodeljeno' : 'kvota'}{leave.quotaAssumed && <> <span className="badge">predpostavka</span></>}</span><b>{leave.quota}</b>
              <span>Letni dopust: porabljen</span><b>{leave.used}</b>
              <span>Letni dopust: ostanek</span><b>{leave.remaining}</b>
              <span>Bolniške (BS)</span><b>{t.absences.BS ?? 0}</b>
              <span>Izobraževanje (SI)</span><b>{t.absences.SI ?? 0}</b>
              <span>Študijski dopust (ŠD)</span><b>{t.absences['ŠD'] ?? 0}</b>
              <span>Koriščenje ur (KU)</span><b>{t.absences.KU ?? 0}</b>
            </div>
            <p className="note">Šteti so dnevi v objavljenih urnikih. Prenos dopusta iz prejšnjega leta še ni upoštevan.</p>
          </div>
        </div>
      </div>
      </>}
    </div>
  );
}

export function Tile({ label, value, sub, bad }: { label: string; value: string; sub: string; bad?: boolean }) {
  return (
    <div className="ot-tile">
      <div className="ot-label">{label}</div>
      <div className={`big ${bad ? 'red' : ''}`}>{value}</div>
      <div className="note">{sub}</div>
    </div>
  );
}

/**
 * Grouped horizontal bars: the person against the category average, per metric.
 * Two series told apart by fill (solid ink / hatched) and by a direct label on every bar, never by colour alone.
 */
export function CompareChart({ me, avg, who }: { me: FairnessRow; avg: Record<FairnessMetric, number>; who: string }) {
  const max = Math.max(1, ...FAIRNESS_METRICS.flatMap((m) => [me.norm[m], avg[m]]));
  const W = 640, LEFT = 96, RIGHT = 150, BAR = 18, GAP = 4, GROUP = 2 * BAR + GAP + 20;
  const scale = (v: number) => (v / max) * (W - LEFT - RIGHT);
  return (
    <svg className="ot-chart" viewBox={`0 0 ${W} ${FAIRNESS_METRICS.length * GROUP}`} role="img"
      aria-label={`${who} in povprečje kategorije na 100 % zaposlitve: ${FAIRNESS_METRICS.map((m) => `${METRIC_LABEL[m]} ${num(me.norm[m])} proti ${num(avg[m])}`).join(', ')}`}>
      <defs>
        <pattern id="ot-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" className="ot-chart-avg-bg" /><line x1="0" y1="0" x2="0" y2="6" className="ot-chart-avg-line" />
        </pattern>
      </defs>
      {FAIRNESS_METRICS.map((m, i) => {
        const y = i * GROUP + 8;
        return (
          <g key={m}>
            <text x={0} y={y + BAR + GAP / 2 + 5} className="ot-chart-cat">{METRIC_LABEL[m]}</text>
            <line x1={LEFT} y1={y - 4} x2={LEFT} y2={y + 2 * BAR + GAP + 4} className="ot-chart-axis" />
            <rect x={LEFT} y={y} width={Math.max(1, scale(me.norm[m]))} height={BAR} className="ot-chart-me"><title>{`${who}: ${num(me.norm[m])} (dejansko ${me[m]})`}</title></rect>
            <text x={LEFT + scale(me.norm[m]) + 6} y={y + BAR - 4} className="ot-chart-val">{num(me.norm[m])} · {who.toLowerCase() === 'jaz' ? 'jaz' : 'oseba'}{me.employmentPct !== 100 ? ` (dejansko ${me[m]})` : ''}</text>
            <rect x={LEFT} y={y + BAR + GAP} width={Math.max(1, scale(avg[m]))} height={BAR} fill="url(#ot-hatch)" className="ot-chart-avg"><title>{`Povprečje kategorije: ${num(avg[m])}`}</title></rect>
            <text x={LEFT + scale(avg[m]) + 6} y={y + 2 * BAR + GAP - 4} className="ot-chart-val">{num(avg[m])} · povprečje</text>
          </g>
        );
      })}
    </svg>
  );
}

type SortKey = 'name' | 'employmentPct' | 'shifts' | 'balance' | FairnessMetric;

function Fairness({ showBalance }: { showBalance: boolean }) {
  const persons = useTable('persons');
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const { assignments } = usePublished();
  const { versions, years } = useYears();
  const allMonths = useMemo(() => publishedMonths(versions), [versions]);
  const [period, setPeriod] = useState<string>(String(years[years.length - 1] ?? ''));
  const [category, setCategory] = useState<PersonCategory | 'all'>('all');
  const [factorText, setFactorText] = useState(String(DEFAULT_OUTLIER_FACTOR).replace('.', ','));
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'nights', dir: -1 });
  const parsed = Number(factorText.replace(',', '.'));
  const factorOk = Number.isFinite(parsed) && parsed >= 1 && parsed <= 5;
  const factor = factorOk ? parsed : DEFAULT_OUTLIER_FACTOR;
  const months = period.length === 4 ? allMonths.filter((m) => m.startsWith(period)) : [period];
  const { rows, averages } = useMemo(() => fairness(persons, months, assignments, types, holidays, factor),
    [persons, period, allMonths, assignments, types, holidays, factor]);
  const names = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);
  const categories = [...new Set(rows.map((r) => r.category))];
  const avgOf = new Map(averages.map((a) => [a.category, a]));
  const value = (r: FairnessRow, k: SortKey): number | string =>
    k === 'name' ? names.get(r.personId) ?? '' : k === 'employmentPct' || k === 'shifts' || k === 'balance' ? r[k] : r.norm[k];
  const shown = rows.filter((r) => category === 'all' || r.category === category).sort((a, b) => {
    const x = value(a, sort.key), y = value(b, sort.key);
    return (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y)) * sort.dir || a.personId.localeCompare(b.personId);
  });
  const flagged = shown.filter((r) => FAIRNESS_METRICS.some((m) => r.outlier[m])).length;
  const Th = ({ k, children }: { k: SortKey; children: string }) => (
    <th aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="ot-sort" onClick={() => setSort({ key: k, dir: sort.key === k ? (sort.dir === 1 ? -1 : 1) : k === 'name' ? 1 : -1 })}>
        {children}<span aria-hidden="true">{sort.key === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</span>
      </button>
    </th>
  );

  if (!allMonths.length) return <Empty>Ni objavljenih urnikov.</Empty>;
  return (
    <div>
      <div className="row ot-filters">
        <Field label="Obdobje">
          <select value={period} onChange={(e) => setPeriod(e.target.value)}>
            {years.map((y) => <option key={y} value={String(y)}>leto {y} ({allMonths.filter((m) => m.startsWith(String(y))).length} obj. mes.)</option>)}
            {allMonths.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
          </select>
        </Field>
        <Field label="Kategorija">
          <select value={category} onChange={(e) => setCategory(e.target.value as PersonCategory | 'all')}>
            <option value="all">vse</option>
            {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </Field>
        <Field label="Prag odstopanja (× povprečje)">
          <input inputMode="decimal" value={factorText} onChange={(e) => setFactorText(e.target.value)} aria-invalid={!factorOk} className="ot-short" />
        </Field>
        <span className="badge">predpostavka</span>
      </div>
      {!factorOk && <p className="note red">Prag mora biti število med 1 in 5. Uporabljen je privzeti {String(DEFAULT_OUTLIER_FACTOR).replace('.', ',')}.</p>}
      <p className="note">
        Nočne, vikendi in prazniki so prikazani kot dejansko število in preračunano na 100 % zaposlitve (v oklepaju).
        Označeni so tisti, ki imajo preračunano vrednost nad {num(factor)}× povprečja svoje kategorije in vsaj {OUTLIER_MIN_COUNT} taki izmeni.
        V povprečje so vključene samo osebe z vsaj eno izmeno v obdobju. Prag ni potrjen z oddelkom.
      </p>

      <div className="ot-scroll">
        <table className="plain ot-table ot-num ot-avg">
          <caption className="ot-caption">Povprečja kategorij (na 100 % zaposlitve)</caption>
          <thead><tr><th>Kategorija</th><th>Vzorec (n)</th>{FAIRNESS_METRICS.map((m) => <th key={m}>{METRIC_LABEL[m]}</th>)}{showBalance && <th>Saldo ur</th>}</tr></thead>
          <tbody>
            {averages.map((a) => (
              <tr key={a.category}><td>{CATEGORY_LABEL[a.category]}</td><td>{a.n}</td>{FAIRNESS_METRICS.map((m) => <td key={m}>{num(a.norm[m])}</td>)}{showBalance && <td>{signed(a.balance)}</td>}</tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Osebe ({shown.length}), odstopajočih: <span className={flagged ? 'red' : ''}>{flagged}</span></h3>
      <div className="ot-scroll">
        <table className="plain ot-table ot-num">
          <thead>
            <tr>
              <Th k="name">Oseba</Th><th>Kategorija</th><Th k="employmentPct">Zaposlitev</Th><Th k="shifts">Izmene</Th>
              {FAIRNESS_METRICS.map((m) => <Th key={m} k={m}>{METRIC_LABEL[m]}</Th>)}
              {showBalance && <Th k="balance">Saldo ur</Th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const avg = avgOf.get(r.category);
              return (
                <tr key={r.personId} className={r.shifts === 0 ? 'ot-muted' : ''}>
                  <td>{names.get(r.personId)}</td><td>{CATEGORY_LABEL[r.category]}</td><td>{r.employmentPct} %</td><td>{r.shifts}</td>
                  {FAIRNESS_METRICS.map((m) => (
                    <td key={m} className={r.outlier[m] ? 'ot-outlier' : ''}>
                      {r[m]} <span className="note">({num(r.norm[m])})</span>
                      {r.outlier[m] && avg && <span className="ot-flag"> ▲ {num(r.norm[m] / avg.norm[m])}×</span>}
                    </td>
                  ))}
                  {showBalance && <td className={r.balance < 0 ? 'red' : ''}>{signed(r.balance)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
