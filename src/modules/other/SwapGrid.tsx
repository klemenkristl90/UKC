// "Urnik za menjave": the published schedule of everybody as a light, read-only grid. Click a shift of person A,
// then a cell of person B (a shift = 1:1 swap, an empty day = B takes over). A preview shows who gets which shift,
// rule violations and the effect on coverage. The admin swaps directly, an employee proposes (own shift first).
// No hours, obligation or balance here: employees must not see hours of others.
import { useMemo, useState } from 'react';
import { useTable } from '@/data/db';
import { dayOf, formatDate, formatMonth, isWeekend, monthDates, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import { isHoliday } from '@/domain/holidays';
import { isRostered } from '@/domain/persons';
import { shiftTypeMap } from '@/domain/shiftTypes';
import { changeLines, evaluateSwap, opFromCells, type GridCell, type SwapContext } from '@/domain/swaps';
import type { Assignment, Person, ShiftType } from '@/domain/types';
import { cellClass } from '@/modules/schedule/shared';
import { adminSwapNow, createSwap, type Result } from './actions';
import { publishedMonths, today } from './published';
import { dayLabel, Empty, Feedback, Field, usePersonNames, usePublished } from './ui';

type Group = 'all' | 'ezb' | 'ezp' | 'prip';
const GROUPS: [Group, string][] = [['ezb', 'EzB in POD'], ['ezp', 'EzP in MK'], ['prip', 'Pripravniki'], ['all', 'Vsi']];
const GROUP_UNITS: Record<Exclude<Group, 'all'>, string[]> = { ezb: ['EZB', 'POD'], ezp: ['EZP', 'MK'], prip: ['PRIP'] };

/** Does the person belong to the group in this month (a shift of the group's units, or PRIP on the person)? */
export function inGroup(group: Group, p: Person, rows: Assignment[], tmap: Map<string, ShiftType>): boolean {
  if (group === 'all') return rows.length > 0;
  const units = GROUP_UNITS[group];
  if (group === 'prip' && (p.units.includes('PRIP') || rows.some((a) => a.post))) return true;
  return rows.some((a) => { const u = tmap.get(a.code)?.unit; return !!u && units.includes(u); });
}

/** The cell's shift: the first assignment of the day that is a shift (absences and other codes are shown, not picked). */
const shiftOf = (rows: Assignment[] | undefined, tmap: Map<string, ShiftType>) => rows?.find((a) => tmap.get(a.code)?.kind === 'shift');

function useCtx(): SwapContext {
  const { assignments } = usePublished();
  const persons = useTable('persons');
  const types = useTable('shiftTypes');
  const rules = useTable('coverageRules');
  const holidays = useTable('holidays');
  return useMemo(() => ({ assignments, persons, types, rules, holidays }), [assignments, persons, types, rules, holidays]);
}

export function SwapGrid({ meId, isAdmin }: { meId: string; isAdmin: boolean }) {
  const ctx = useCtx();
  const { versions } = usePublished();
  const name = usePersonNames();
  const months = useMemo(() => publishedMonths(versions), [versions]);
  const [month, setMonth] = useState(() => (months.includes(today().slice(0, 7)) ? today().slice(0, 7) : months[months.length - 1] ?? ''));
  const [group, setGroup] = useState<Group>('ezb');
  const [first, setFirst] = useState<(GridCell & { code: string }) | null>(null);
  const [second, setSecond] = useState<GridCell | null>(null);
  const [hint, setHint] = useState('');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  const tmap = useMemo(() => shiftTypeMap(ctx.types), [ctx.types]);
  const dates = useMemo(() => (month ? monthDates(month) : []), [month]);
  const byCell = useMemo(() => {
    const m = new Map<string, Assignment[]>();
    for (const a of ctx.assignments) {
      if (!a.date.startsWith(month)) continue;
      const k = `${a.personId}|${a.date}`;
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return m;
  }, [ctx.assignments, month]);
  const rows = useMemo(() => ctx.persons.filter(isRostered).filter((p) => {
    const mine = dates.flatMap((d) => byCell.get(`${p.id}|${d}`) ?? []);
    return inGroup(group, p, mine, tmap);
  }).sort((a, b) => Number(b.id === meId) - Number(a.id === meId) || a.displayName.localeCompare(b.displayName, 'sl', { numeric: true })), [ctx.persons, dates, byCell, group, tmap, meId]);

  const op = first && second ? opFromCells(first, second) : null;
  const ev = useMemo(() => (op ? evaluateSwap(op, ctx) : null), [op?.type, op?.requesterId, op?.fromDate, op?.fromCode, op?.counterpartId, op?.toDate, op?.toCode, ctx]);
  const reset = () => { setFirst(null); setSecond(null); setHint(''); setNote(''); };

  const click = (p: Person, date: string) => {
    setResult(null);
    const mine = byCell.get(`${p.id}|${date}`);
    const sh = shiftOf(mine, tmap);
    if (date < today()) { setHint('Pretekle izmene se ne menjajo.'); return; }
    const selectFirst = () => {
      if (!sh) return false;
      if (!isAdmin && p.id !== meId) { setHint('Kot zaposleni najprej izberi svojo izmeno, potem še drugo osebo.'); return true; }
      setFirst({ personId: p.id, date, code: sh.code }); setSecond(null); setHint(''); return true;
    };
    if (!first) {
      if (!selectFirst()) setHint(isAdmin ? 'Klikni izmeno osebe, ki jo želiš zamenjati.' : 'Najprej klikni svojo izmeno.');
      return;
    }
    if (p.id === first.personId) {
      if (date === first.date) { reset(); return; }
      if (!selectFirst()) setHint('Za drugo osebo klikni njeno izmeno ali prazen dan.');
      return;
    }
    if (mine?.length && !sh) { setHint(`Oseba je ta dan odsotna (${mine[0].code}).`); return; }
    setSecond({ personId: p.id, date, code: sh?.code }); setHint('');
  };

  const submit = (force: boolean) => {
    if (!op) return;
    const r = isAdmin ? adminSwapNow(meId, op, note, force) : createSwap(meId, op, note);
    setResult(r);
    if (r.ok) reset();
  };

  if (!months.length) return <Empty>Ni objavljenega urnika.</Empty>;
  const lines = op ? changeLines(op) : [];
  const text = (x?: { date: string; code: string }) => (x ? `${x.code} ${dayLabel(x.date)}` : '');
  return (
    <div>
      <div className="row ot-filters">
        <Field label="Mesec">
          <select value={month} onChange={(e) => { setMonth(e.target.value); reset(); }}>
            {months.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
          </select>
        </Field>
        <Field label="Enota">
          <select value={group} onChange={(e) => { setGroup(e.target.value as Group); reset(); }}>
            {GROUPS.map(([g, t]) => <option key={g} value={g}>{t}</option>)}
          </select>
        </Field>
        <p className="note ot-grow">
          {isAdmin ? 'Klikni izmeno osebe A, nato izmeno ali prazen dan osebe B.' : 'Klikni svojo izmeno, nato izmeno ali prazen dan sodelavca.'}
          {' '}Prazen dan = sodelavec prevzame tvojo izmeno. Prikazan je objavljeni urnik.
        </p>
      </div>
      <p className="note" role="status" aria-live="polite">{hint}</p>

      {rows.length === 0 ? <Empty>V tem mesecu in enoti ni oseb z izmenami.</Empty> : (
        <div className="grid-wrap ot-swapgrid">
          <table className="grid" aria-label={`Urnik za menjave, ${formatMonth(month)}`}>
            <thead>
              <tr>
                <th className="name">Oseba</th>
                {dates.map((d) => (
                  <th key={d} className={`${isWeekend(d) ? 'we' : ''} ${isHoliday(d, ctx.holidays) ? 'hol' : ''} ${d === today() ? 'ot-today' : ''}`}>
                    {dayOf(d)}<div className="note">{WEEKDAYS_SHORT[weekday(d)].slice(0, 2)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className={p.id === meId ? 'ot-me' : ''}>
                  <td className="name">{p.displayName}{p.id === meId ? ' (jaz)' : ''}</td>
                  {dates.map((d) => {
                    const cell = byCell.get(`${p.id}|${d}`);
                    const sh = shiftOf(cell, tmap);
                    const t = tmap.get((sh ?? cell?.[0])?.code ?? '');
                    const isFirst = first?.personId === p.id && first.date === d;
                    const isSecond = second?.personId === p.id && second.date === d;
                    const past = d < today();
                    const pickable = !past && (first
                      ? (p.id === first.personId ? !!sh && (isAdmin || p.id === meId) : !(cell?.length && !sh))
                      : !!sh && (isAdmin || p.id === meId));
                    const label = `${p.displayName}, ${formatDate(d)}: ${cell?.length ? cell.map((a) => a.code).join(' ') : 'prosto'}${isFirst ? ' (izbrana izmena)' : isSecond ? ' (druga stran)' : ''}`;
                    return (
                      <td key={d} className={`${cellClass(t)} ${isWeekend(d) && !t ? 'we' : ''} ${isFirst ? 'ot-pick-a' : ''} ${isSecond ? 'ot-pick-b' : ''}`}>
                        <button type="button" className="ot-gcell" aria-label={label} aria-pressed={isFirst || isSecond} disabled={!pickable} onClick={() => click(p, d)}>
                          {cell?.length ? cell.map((a) => a.code).join('/') : ''}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <aside className="panel ot-preview" aria-live="polite" aria-label="Predogled menjave">
        <h3>Predogled</h3>
        {!first && <Empty>Izberi izmeno v urniku.</Empty>}
        {first && !second && <p>Izbrana izmena: <b>{first.code}</b> {dayLabel(first.date)}, {name(first.personId)}. Zdaj klikni izmeno ali prazen dan druge osebe.
          {' '}<button className="small" onClick={reset}>Prekliči izbiro</button></p>}
        {op && ev && (
          <>
            <ul className="ot-list">
              {lines.map((l) => (
                <li key={l.personId}><b>{name(l.personId)}</b>:{' '}
                  {l.gives && <>odda {text(l.gives)}</>}{l.gives && l.gets && ', '}{l.gets && <>dobi {text(l.gets)}</>}</li>
              ))}
            </ul>
            {ev.violations.length > 0 && <ul className="red ot-list">{ev.violations.map((v, i) => <li key={i}>Kršitev: {v.message}</li>)}</ul>}
            {ev.sim.ok === false && <p className="note red">{ev.reasons.join('; ')}</p>}
            {ev.coverageChanges.length > 0
              ? <ul className="ot-list">{ev.coverageChanges.map((c, i) => <li key={i}>Pokritost {c.group} {formatDate(c.date)}: {c.before} → {c.after}</li>)}</ul>
              : ev.sim.ok && <p className="note ok">Pokritost se ne spremeni.</p>}
            {ev.compositionChanges.filter((c) => c.after < c.before).map((c, i) => <p key={i} className="note">Sestava {c.group} {formatDate(c.date)}: samostojnih {c.before} → {c.after}</p>)}
            {ev.violations.length === 0 && ev.sim.ok && ev.compositionChanges.every((c) => c.after >= c.before) && <p className="note ok">Brez kršitev pravil.</p>}
            <Field label="Opomba (neobvezno)"><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="row">
              {isAdmin ? (
                <button className="pri" disabled={!ev.sim.ok} onClick={() => submit(ev.decision === 'blocked')}>
                  {ev.decision === 'blocked' ? 'Zamenjaj kljub kršitvam' : 'Zamenjaj'}
                </button>
              ) : (
                <button className="pri" disabled={ev.decision === 'blocked'} onClick={() => submit(false)}>Predlagaj menjavo</button>
              )}
              <button onClick={reset}>Prekliči</button>
            </div>
            <p className="note">
              {isAdmin ? 'Zamenjava se takoj vpiše v urnik; oba dobita obvestilo, v dnevniku ostane zapis.'
                : `Predlog gre osebi ${name(op.counterpartId)}; ko ga sprejme, menjavo potrdi še admin. Urnik se spremeni šele po potrditvi.`}
            </p>
          </>
        )}
        <Feedback result={result} />
      </aside>
    </div>
  );
}
