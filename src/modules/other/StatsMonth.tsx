// Statistika, "Mesec": the whole month of one person: summary, calendar, list of days, shifts per week and the
// comparison with the category average. All numbers come from personMonthDetail / personMonthStats (domain/stats.ts).
import { useMemo } from 'react';
import { useTable } from '@/data/db';
import { dayOf, formatDate, formatMonth, WEEKDAYS_SHORT } from '@/domain/dates';
import { fairness, personMonthDetail, type MonthDetail, type WeekRow } from '@/domain/stats';
import { shiftTypeMap } from '@/domain/shiftTypes';
import type { Person } from '@/domain/types';
import { cellClass } from '@/modules/schedule/shared';
import { CATEGORY_LABEL, Empty, num, signed, usePublished } from './ui';
import { useBalanceVisible } from './StatusPanel';
import { CompareChart, Tile, UNIT_LABEL } from './StatsPage';

const WEEKDAY_FULL = ['ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota', 'nedelja'];

export function MonthView({ person, month, isMe }: { person: Person; month: string; isMe: boolean }) {
  const seeBalance = useBalanceVisible(person);
  const persons = useTable('persons');
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const { assignments } = usePublished();
  const tmap = useMemo(() => shiftTypeMap(types), [types]);
  const mine = useMemo(() => assignments.filter((a) => a.personId === person.id), [assignments, person.id]);
  const detail = useMemo(() => personMonthDetail(person, month, mine, types, holidays), [person, month, mine, types, holidays]);
  const fair = useMemo(() => fairness(persons, [month], assignments, types, holidays), [persons, month, assignments, types, holidays]);
  const myRow = fair.rows.find((r) => r.personId === person.id);
  const avg = fair.averages.find((a) => a.category === person.category);
  const r = detail.row;
  const absCodes = Object.entries(r.absences).sort((a, b) => b[1] - a[1]);
  const calByDate = new Map(detail.days.map((d) => [d.date, d]));
  if (!month) return <Empty>Ni objavljenega urnika.</Empty>;
  return (
    <div>
      <h3>{formatMonth(month)}</h3>
      <div className="ot-tiles">
        <Tile label="Izmene" value={String(r.shifts)} sub={`${num(r.hours)} h skupaj`} />
        <Tile label="Ure" value={num(r.hours)} sub={`obveza ${num(r.obligation)} h`} />
        {seeBalance && <Tile label="Saldo ur" value={signed(r.balance)} sub="ure − obveza" bad={r.balance < 0} />}
        <Tile label="Nočne" value={String(r.nights)} sub={`od ${r.shifts} izmen`} />
        <Tile label="Vikendi" value={String(r.weekendShifts)} sub="izmene v soboto ali nedeljo" />
        <Tile label="Prazniki" value={String(r.holidayShifts)} sub="izmene na praznik" />
        <Tile label="Odsotnosti" value={String(r.absenceDays)} sub={absCodes.length ? absCodes.map(([c, n]) => `${c} ${n}`).join(', ') : 'ni dni odsotnosti'} />
      </div>
      {detail.days.length === 0 && <Empty>V tem mesecu {isMe ? 'nimaš' : 'oseba nima'} vpisanih izmen ali odsotnosti.</Empty>}

      <div className="two">
        <div>
          <div className="panel">
            <h3>Koledar meseca</h3>
            <div className="ot-scroll">
              <table className="grid ot-cal" aria-label={`Koledar ${formatMonth(month)}`}>
                <thead><tr>{WEEKDAYS_SHORT.map((w, i) => <th key={w} className={i >= 5 ? 'we' : ''}>{w}</th>)}</tr></thead>
                <tbody>
                  {detail.calendar.map((week, wi) => (
                    <tr key={wi}>
                      {week.map((d, i) => {
                        const e = d ? calByDate.get(d) : undefined;
                        return (
                          <td key={i} className={`${e ? cellClass(tmap.get(e.code)) : d && i >= 5 ? 'we' : ''} ${d ? '' : 'ot-cal-off'} ${e?.holiday ? 'hol' : ''}`}
                            title={e ? `${formatDate(e.date)}: ${e.name}${e.time ? `, ${e.time}` : ''}` : undefined}>
                            {d && <><span className="ot-cal-day">{dayOf(d)}</span><span className="ot-cal-code">{e?.code ?? ''}</span></>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="note">Barve kod so kot v urniku: dnevne, nočne, EzP, opazovalnica, odsotnosti. Rdeča številka je praznik.</p>
          </div>

          <div className="panel">
            <h3>Izmene po tednih</h3>
            <WeekChart weeks={detail.weeks} />
            <p className="note">Tedni se začnejo v ponedeljek; vrednosti so število dnevnih izmen, nočnih izmen in dni odsotnosti.</p>
          </div>

          <div className="panel">
            <h3>Primerjava s povprečjem kategorije</h3>
            {myRow && avg && avg.n > 1 ? (
              <>
                <div className="ot-scroll"><CompareChart me={myRow} avg={avg.norm} who={isMe ? 'Jaz' : person.displayName} /></div>
                <p className="note">
                  Povprečje: {CATEGORY_LABEL[person.category]}, n = {avg.n} oseb z vsaj eno izmeno v mesecu, brez imen.
                  Vrednosti so preračunane na 100 % zaposlitve. Povprečni saldo kategorije: {signed(avg.balance)} h, {isMe ? 'moj' : 'izbrane osebe'}: {signed(r.balance)} h.
                </p>
              </>
            ) : <Empty>Premalo oseb v kategoriji za anonimno primerjavo (n = {avg?.n ?? 0}).</Empty>}
          </div>
        </div>

        <div>
          <div className="panel">
            <h3>Dnevi po enotah</h3>
            {Object.keys(r.byUnit).length === 0 ? <Empty>Ni izmen.</Empty> : (
              <div className="kv">
                {Object.entries(r.byUnit).sort((a, b) => b[1] - a[1]).map(([u, n]) => [<span key={u}>{UNIT_LABEL[u] ?? u}</span>, <b key={`${u}n`}>{n}</b>])}
              </div>
            )}
            {absCodes.length > 0 && (
              <>
                <h3>Odsotnosti po kodah</h3>
                <div className="kv">
                  {absCodes.map(([c, n]) => [<span key={c}>{tmap.get(c)?.name ?? c} ({c})</span>, <b key={`${c}n`}>{n}</b>])}
                </div>
              </>
            )}
            <p className="note">Vsaka izmena šteje 12 ur, vsak dan odsotnosti 8 ur; obveza = delovni dnevi × 8 h × delež zaposlitve.</p>
            {r.unknownCodes.length > 0 && <p className="note red">Neznane kode v urniku (niso štete): {[...new Set(r.unknownCodes)].join(', ')}</p>}
          </div>

          <div className="panel">
            <h3>Vsi dnevi meseca</h3>
            <DayList detail={detail} />
          </div>
        </div>
      </div>
    </div>
  );
}

function DayList({ detail }: { detail: MonthDetail }) {
  if (!detail.days.length) return <Empty>Ni vpisov.</Empty>;
  return (
    <div className="ot-scroll">
      <table className="plain ot-table ot-days">
        <thead><tr><th>Datum</th><th>Dan</th><th>Koda</th><th>Čas</th><th>Enota</th></tr></thead>
        <tbody>
          {detail.days.map((d) => (
            <tr key={d.date + d.code} className={d.kind === 'absence' ? 'ot-muted' : ''}>
              <td className="ot-nowrap">{formatDate(d.date)}</td>
              <td className={d.weekend || d.holiday ? 'red' : ''}>{WEEKDAY_FULL[d.weekday]}{d.holiday ? ' (praznik)' : ''}</td>
              <td><b>{d.code}</b>{d.isNight ? ' ☾' : ''}</td>
              <td className="ot-nowrap">{d.time || (d.kind === 'absence' ? 'odsotnost' : '')}</td>
              <td>{d.unit ? UNIT_LABEL[d.unit] ?? d.unit : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Stacked bars per week: day shifts (solid), night shifts (dark), absence days (hatched), each segment labelled with its count. */
function WeekChart({ weeks }: { weeks: WeekRow[] }) {
  const max = Math.max(1, ...weeks.map((w) => w.dayShifts + w.nightShifts + w.absenceDays));
  const W = 560, LEFT = 86, BAR = 20, ROW = 32, scale = (W - LEFT - 40) / max;
  const label = (w: WeekRow) => `${formatDate(w.start).replace(/ \d{4}$/, '')}`;
  return (
    <div className="ot-scroll">
      <svg className="ot-chart" viewBox={`0 0 ${W} ${weeks.length * ROW + 30}`} role="img"
        aria-label={`Izmene po tednih: ${weeks.map((w) => `teden od ${formatDate(w.start)}: ${w.dayShifts} dnevnih, ${w.nightShifts} nočnih, ${w.absenceDays} dni odsotnosti`).join('; ')}`}>
        <defs>
          <pattern id="ot-hatch2" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" className="ot-chart-avg-bg" /><line x1="0" y1="0" x2="0" y2="6" className="ot-chart-avg-line" />
          </pattern>
        </defs>
        {weeks.map((w, i) => {
          const y = i * ROW + 4;
          const segs = [
            { n: w.dayShifts, cls: 'ot-chart-me', name: 'dnevne' },
            { n: w.nightShifts, cls: 'ot-chart-night', name: 'nočne' },
            { n: w.absenceDays, cls: 'ot-chart-abs', name: 'odsotnost' },
          ];
          let x = LEFT;
          return (
            <g key={w.start}>
              <text x={0} y={y + BAR - 5} className="ot-chart-cat">{label(w)}</text>
              <line x1={LEFT} y1={y - 2} x2={LEFT} y2={y + BAR + 2} className="ot-chart-axis" />
              {segs.map((s) => {
                if (!s.n) return null;
                const width = s.n * scale, x0 = x;
                x += width;
                return (
                  <g key={s.name}>
                    <rect x={x0} y={y} width={width} height={BAR} className={s.cls} fill={s.name === 'odsotnost' ? 'url(#ot-hatch2)' : undefined}><title>{`${s.n} ${s.name}`}</title></rect>
                    <text x={x0 + width / 2} y={y + BAR - 6} textAnchor="middle" className={s.name === 'dnevne' || s.name === 'nočne' ? 'ot-chart-seg-on' : 'ot-chart-seg'}>{s.n}</text>
                  </g>
                );
              })}
              {x === LEFT && <text x={LEFT + 6} y={y + BAR - 5} className="ot-chart-val">0</text>}
            </g>
          );
        })}
        <g transform={`translate(${LEFT},${weeks.length * ROW + 8})`} className="ot-chart-val">
          <rect width="12" height="12" className="ot-chart-me" /><text x="18" y="11">dnevne</text>
          <rect x="90" width="12" height="12" className="ot-chart-night" /><text x="108" y="11">nočne</text>
          <rect x="180" width="12" height="12" fill="url(#ot-hatch2)" className="ot-chart-avg" /><text x="198" y="11">odsotnost</text>
        </g>
      </svg>
    </div>
  );
}
