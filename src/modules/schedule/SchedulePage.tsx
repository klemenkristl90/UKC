// Read-only view of the schedule grid (foundation). Module C turns this into the editor.
import { useMemo } from 'react';
import { useTable } from '@/data/db';
import { SEED_MONTH, SEED_VERSION_ID } from '@/data/seed';
import { dayOf, formatMonth, isWeekend, monthDates, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import { isHoliday } from '@/domain/holidays';
import { personMonthStats } from '@/domain/hours';
import { coverage } from '@/domain/coverage';
import { shiftTypeMap } from '@/domain/shiftTypes';
import type { Person, ShiftType } from '@/domain/types';

const GROUPS: [string, Person['category'][]][] = [
  ['Specialisti', ['specialist']],
  ['Specializanti', ['specializant']],
  ['Gostujoči in krožeči', ['rotating_specializant', 'sekundarij', 'guest']],
];
const COVERAGE_GROUPS = ['BD', 'BN', 'PA1D', 'PA2D', 'PAN', 'POD'];

export function cellClass(t: ShiftType | undefined): string {
  if (!t) return '';
  if (t.kind === 'absence') return 'c-abs';
  if (t.isNight) return 'c-night';
  if (t.unit === 'EZP' || t.unit === 'MK') return 'c-ezp';
  if (t.unit === 'POD') return 'c-pod';
  return 'c-day';
}

export function SchedulePage() {
  const month = SEED_MONTH;
  const persons = useTable('persons');
  const all = useTable('assignments');
  const types = useTable('shiftTypes');
  const rules = useTable('coverageRules');
  const holidays = useTable('holidays');
  const dates = useMemo(() => monthDates(month), [month]);
  const assignments = useMemo(() => all.filter((a) => a.versionId === SEED_VERSION_ID), [all]);
  const byCell = useMemo(() => new Map(assignments.map((a) => [`${a.personId}|${a.date}`, a])), [assignments]);
  const tmap = useMemo(() => shiftTypeMap(types), [types]);
  const cov = useMemo(
    () => coverage(COVERAGE_GROUPS, dates, assignments, types, rules, holidays),
    [dates, assignments, types, rules, holidays],
  );
  const bad = Object.values(cov).flat().filter((c) => !c.ok).length;

  return (
    <section>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>Urnik EzB, {formatMonth(month)}</h2>
        <span className={`badge ${bad ? 'red' : ''}`}>{bad ? `${bad} kršitev pokritosti` : 'Pokritost v redu'}</span>
      </div>
      <p className="note">Anonimizirani podatki. Urejanje pride z modulom Urnik.</p>
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th className="name">Oseba</th>
              {dates.map((d) => (
                <th key={d} className={`${isWeekend(d) ? 'we' : ''} ${isHoliday(d, holidays) ? 'hol' : ''}`}>
                  {WEEKDAYS_SHORT[weekday(d)]}<br />{dayOf(d)}
                </th>
              ))}
              <th className="sum">Izmene</th><th className="sum">Ure</th><th className="sum">Obveza</th>
              <th className="sum">Saldo</th><th className="sum">Nočne</th><th className="sum">Vikend</th>
            </tr>
          </thead>
          <tbody>
            {GROUPS.map(([label, cats]) => {
              const rows = persons.filter((p) => cats.includes(p.category));
              if (!rows.length) return null;
              return [
                <tr key={label} className="group"><td colSpan={dates.length + 7}>{label}</td></tr>,
                ...rows.map((p) => {
                  const mine = assignments.filter((a) => a.personId === p.id);
                  const s = personMonthStats(p, month, mine, types, holidays);
                  return (
                    <tr key={p.id}>
                      <td className="name">{p.displayName} <span className="note">{p.employmentPct} %</span></td>
                      {dates.map((d) => {
                        const a = byCell.get(`${p.id}|${d}`);
                        return (
                          <td key={d} className={a ? cellClass(tmap.get(a.code)) : isWeekend(d) ? 'we' : ''}>
                            {a?.code ?? ''}
                          </td>
                        );
                      })}
                      <td className="sum">{s.shifts}</td><td className="sum">{s.hours}</td>
                      <td className="sum">{s.obligation}</td>
                      <td className={`sum ${s.balance < 0 ? 'neg' : ''}`}>{s.balance > 0 ? '+' : ''}{s.balance}</td>
                      <td className="sum">{s.nights}</td><td className="sum">{s.weekendShifts}</td>
                    </tr>
                  );
                }),
              ];
            })}
          </tbody>
          <tfoot>
            {COVERAGE_GROUPS.map((g) => (
              <tr key={g}>
                <td className="name">Število {g}</td>
                {cov[g].map((c) => <td key={c.date} className={c.ok ? '' : 'bad'}>{c.count}</td>)}
                <td colSpan={6} />
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
    </section>
  );
}
