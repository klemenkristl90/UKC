// Joint view: every obligation of a person from all units in one grid, conflicts between units marked.
import { Avatar } from '@/ui/Avatar';
import { useSession } from '@/auth/session';
import { canSeeBalance } from '@/domain/permissions';
import { useMemo, useState } from 'react';
import { useTable } from '@/data/db';
import { dayOf, formatDate, isWeekend, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import { elsewhereHours, personMonthStats } from '@/domain/hours';
import { BOARDS, type Board, latestPublished, latestVersion } from '@/domain/schedule';
import { crossUnitConflicts, uniqueAssignments, type UnitAssignment } from '@/domain/scheduleConflicts';
import { shiftTypeMap } from '@/domain/shiftTypes';
import type { Person, ScheduleVersion } from '@/domain/types';
import { cellClass } from './shared';

const GROUPS: [string, Person['category'][]][] = [
  ['Specialisti', ['specialist']], ['Specializanti', ['specializant']],
  ['Gostujoči in krožeči', ['rotating_specializant', 'sekundarij', 'guest']], ['Pripravniki', ['pripravnik']],
];
const STATUS = { draft: 'osnutek', review: 'v pregledu', published: 'objavljen' } as const;

export function JointView({ month, dates, canEdit, onPerson }: { month: string; dates: string[]; canEdit: (b: Board) => boolean; onPerson: (id: string) => void }) {
  const { person: me, isAdmin } = useSession();
  const persons = useTable('persons');
  const versions = useTable('versions');
  const all = useTable('assignments');
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const adjustments = useTable('timeAdjustments');
  const [drafts, setDrafts] = useState(false);
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const mayDrafts = BOARDS.some(canEdit);
  const tmap = useMemo(() => shiftTypeMap(types), [types]);
  const hol = useMemo(() => new Map(holidays.map((h) => [h.date, h.name])), [holidays]);

  const chosen = useMemo(() => BOARDS.map((b) => ({
    board: b, version: (drafts && canEdit(b) ? latestVersion(versions, month, b.unit) : latestPublished(versions, month, b.unit)) as ScheduleVersion | undefined,
  })), [versions, month, drafts, canEdit]);

  const entries = useMemo<UnitAssignment[]>(() => {
    const unitOf = new Map(chosen.filter((c) => c.version).map((c) => [c.version!.id, c.board.id as string]));
    return all.filter((a) => unitOf.has(a.versionId)).map((a) => ({ personId: a.personId, date: a.date, code: a.code, post: a.post, unit: unitOf.get(a.versionId)! }));
  }, [all, chosen]);
  const conflicts = useMemo(() => crossUnitConflicts(entries, types), [entries, types]);
  const conflictAt = useMemo(() => new Map(conflicts.map((c) => [`${c.personId}|${c.date}`, c.message])), [conflicts]);

  const byCell = useMemo(() => {
    const m = new Map<string, UnitAssignment[]>();
    for (const e of entries) {
      const k = `${e.personId}|${e.date}`;
      const cur = m.get(k);
      if (!cur) m.set(k, [e]);
      else if (!cur.some((x) => x.code === e.code && x.post === e.post)) cur.push(e);
    }
    return m;
  }, [entries]);

  const sections = useMemo(() => {
    const withEntries = new Set(entries.map((e) => e.personId));
    const withConflict = new Set(conflicts.map((c) => c.personId));
    return GROUPS.map(([label, cats]) => ({
      label, rows: persons.filter((p) => cats.includes(p.category) && withEntries.has(p.id) && (!onlyConflicts || withConflict.has(p.id))),
    })).filter((s) => s.rows.length);
  }, [persons, entries, conflicts, onlyConflicts]);
  const nameOf = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);

  const go = (pid: string, date: string) => {
    const id = `schj-${pid}-${date}`;
    setFlash(id);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'center', inline: 'center' }));
  };

  return (
    <div className="sch-editor">
      <div className="row sch-jointbar">
        {chosen.map(({ board, version }) => (
          <span key={board.id} className="badge">{board.id}: {version ? `v${version.number} ${STATUS[version.status]}` : 'ni objavljeno'}</span>
        ))}
        {mayDrafts && <label className="sch-check"><input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} /> Vključi osnutke</label>}
        <label className="sch-check"><input type="checkbox" checked={onlyConflicts} onChange={(e) => setOnlyConflicts(e.target.checked)} /> Samo osebe s konflikti</label>
        <span className={`badge ${conflicts.length ? 'red' : ''}`}>{conflicts.length ? `${conflicts.length} konfliktov med enotami` : 'Ni konfliktov med enotami'}</span>
      </div>
      <div className="grid-wrap sch-wrap" tabIndex={0} aria-label="Skupni pogled vseh enot (samo za branje)">
        <table className="grid sch-grid sch-joint">
          <thead>
            <tr>
              <th className="name">Oseba</th>
              {dates.map((d) => (
                <th key={d} title={hol.get(d)} className={`${isWeekend(d) ? 'we' : ''} ${hol.has(d) ? 'hol' : ''}`}>{WEEKDAYS_SHORT[weekday(d)]}<br />{dayOf(d)}</th>
              ))}
              <th className="sum">Izmene</th><th className="sum">Ure</th><th className="sum">Saldo</th>
            </tr>
          </thead>
          <tbody>
            {sections.map((s) => [
              <tr key={s.label} className="group"><td colSpan={dates.length + 4}><span>{s.label} ({s.rows.length})</span></td></tr>,
              ...s.rows.map((p) => {
                const mine = uniqueAssignments(entries.filter((e) => e.personId === p.id));
                const st = personMonthStats(p, month, mine, types, holidays, elsewhereHours(adjustments, p.id, month));
                return (
                  <tr key={p.id}>
                    <th className="name" scope="row"><button type="button" className="sch-name" onClick={() => onPerson(p.id)}><Avatar person={p} size={20} /> {p.displayName}</button></th>
                    {dates.map((d) => {
                      const list = byCell.get(`${p.id}|${d}`);
                      const conflict = conflictAt.get(`${p.id}|${d}`);
                      const id = `schj-${p.id}-${d}`;
                      let cls = list ? (list.length === 1 ? cellClass(tmap.get(list[0].code)) : 'sch-multi') : isWeekend(d) || hol.has(d) ? 'we' : '';
                      if (conflict) cls += ' sch-bad sch-viol';
                      if (flash === id) cls += ' sch-act';
                      return (
                        <td key={d} id={id} className={cls}
                          title={list ? [...list.map((e) => `${e.unit}: ${e.post ?? e.code}${tmap.get(e.code) ? ` (${tmap.get(e.code)!.name})` : ''}`), ...(conflict ? [conflict] : [])].join('\n') : undefined}>
                          {list?.map((e) => e.post ?? e.code).join(' / ') ?? ''}
                        </td>
                      );
                    })}
                    <td className="sum">{st.shifts}</td><td className="sum">{canSeeBalance(isAdmin, me?.id, p.id) ? st.hours : '–'}</td>
                    <td className={`sum ${canSeeBalance(isAdmin, me?.id, p.id) && st.balance < 0 ? 'neg' : ''}`}>{canSeeBalance(isAdmin, me?.id, p.id) ? `${st.balance > 0 ? '+' : ''}${st.balance}` : '–'}</td>
                  </tr>
                );
              }),
            ])}
            {!sections.length && <tr><td className="name">Ni vpisov</td><td colSpan={dates.length + 3} /></tr>}
          </tbody>
        </table>
      </div>
      <div className="sch-below">
        <div className="panel">
          <h3>Konflikti med enotami</h3>
          {conflicts.length === 0 ? <p className="ok sch-allok">Nobena oseba nima neusklajenih vpisov v dveh urnikih.</p> : (
            <ul className="sch-problems-flat">
              {conflicts.map((c) => (
                <li key={`${c.personId}${c.date}${c.kind}`}>
                  <button type="button" className="sch-link" onClick={() => go(c.personId, c.date)}>{nameOf.get(c.personId) ?? c.personId}, {formatDate(c.date)}: {c.message}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="panel">
          <h3>Kako brati</h3>
          <p className="note">Mreža združi zadnje objavljene različice vseh enot. Enak vpis v dveh urnikih šteje enkrat. Različna vpisa isti dan (npr. BD1 / PAN) in dnevna izmena po nočni iz druge enote sta označena rdeče. Ure in saldo so sešteti čez vse enote.</p>
        </div>
      </div>
    </div>
  );
}
