// Side panel of one person: wishes for the month, balance, month statistics, notes.
import { useWishRows } from '@/modules/wishes/validWishes';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/auth/session';
import { db, useTable } from '@/data/db';
import { canSeeWishNotes } from '@/domain/permissions';
import { formatDate, formatMonth, monthDates, parseMonth, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import { elsewhereHours, personMonthStats, round1 } from '@/domain/hours';
import { publishedVersions } from '@/domain/mySchedule';
import { uniqueAssignments } from '@/domain/scheduleConflicts';
import { describeWish, wishesForPerson, WISH_LABELS } from '@/domain/scheduleWishes';
import type { Assignment, PersonCategory } from '@/domain/types';

const CATEGORY: Record<PersonCategory, string> = {
  specialist: 'specialist', specializant: 'specializant', rotating_specializant: 'krožeči specializant',
  sekundarij: 'sekundarij', pripravnik: 'pripravnik', guest: 'gost',
};
const WEEKDAY_FULL = ['ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota', 'nedelja'];

interface Props {
  personId: string;
  month: string;
  /** Entries of the version shown in the grid. */
  assignments: Assignment[];
  versionLabel: string;
  /** Wishes are private: owner, admin and the unit's editor only. */
  showWishes: boolean;
  canEditNote: boolean;
  isAdmin: boolean;
  /** Balance block visible (owner or superadmin). */
  showBalance: boolean;
  onClose: () => void;
}

export function PersonPanel({ personId, month, assignments, versionLabel, showWishes, canEditNote, isAdmin, showBalance, onClose }: Props) {
  const person = useTable('persons').find((p) => p.id === personId);
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const wishes = useWishRows();
  const standing = useTable('standingWishes');
  const submissions = useTable('wishSubmissions');
  const versions = useTable('versions');
  const all = useTable('assignments');
  const adjustments = useTable('timeAdjustments');
  const { subject } = useSession();
  // Wish and submission notes: owner and superadmin only (a unit editor sees the wishes, not the notes).
  const seeNotes = canSeeWishNotes(subject, { id: personId, units: person?.units ?? [] });
  const [note, setNote] = useState(person?.scheduleNote ?? '');
  const ref = useRef<HTMLElement | null>(null);
  // Move focus into the panel when it opens or shows another person (keyboard and screen reader users).
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [personId]);
  useEffect(() => { setNote(person?.scheduleNote ?? ''); }, [personId, person?.scheduleNote]);
  // "Ure drugje": hours worked outside the boards of the app this month (rotation, another department).
  const elseRows = useMemo(() => adjustments.filter((a) => a.personId === personId && a.month === month), [adjustments, personId, month]);
  const elsewhere = elsewhereHours(elseRows, personId, month);
  const elseNote = elseRows.map((a) => a.note).filter(Boolean).join('; ');
  const [elseHours, setElseHours] = useState(String(elsewhere || ''));
  const [elseText, setElseText] = useState(elseNote);
  useEffect(() => { setElseHours(String(elsewhere || '')); setElseText(elseNote); }, [personId, month, elsewhere, elseNote]);
  const elseValue = Number(elseHours.replace(',', '.') || 0);
  const elseValid = Number.isFinite(elseValue) && elseValue >= 0 && elseValue <= 400;
  const saveElsewhere = () => {
    if (!elseValid) return;
    const id = `adj_else_${personId}_${month}`;
    const old = elseRows.map((a) => a.id).filter((x) => x !== id);
    if (old.length) db.remove('timeAdjustments', ...old);
    if (elseValue === 0 && !elseText.trim()) { if (elseRows.some((a) => a.id === id)) db.remove('timeAdjustments', id); return; }
    db.upsert('timeAdjustments', { id, personId, month, hours: round1(elseValue), note: elseText.trim(), enteredBy: subject?.personId ?? '', createdAt: new Date().toISOString() });
  };

  const mine = useMemo(() => assignments.filter((a) => a.personId === personId), [assignments, personId]);
  const stats = useMemo(() => (person ? personMonthStats(person, month, mine, types, holidays, elsewhere) : null), [person, month, mine, types, holidays, elsewhere]);

  /** Balance carried from earlier months of the same year (latest published versions of all units). */
  const carry = useMemo(() => {
    if (!person) return null;
    const { year } = parseMonth(month);
    const pub = publishedVersions(versions).filter((v) => v.month < month && v.month.startsWith(String(year)));
    if (!pub.length) return null;
    const ids = new Set(pub.map((v) => v.id));
    const list = uniqueAssignments(all.filter((a) => a.personId === personId && ids.has(a.versionId)));
    const months = [...new Set(pub.map((v) => v.month))];
    return { months: months.length, balance: round1(months.reduce((s, m) => s + personMonthStats(person, m, list, types, holidays, elsewhereHours(adjustments, personId, m)).balance, 0)) };
  }, [person, month, versions, all, personId, types, holidays, adjustments]);

  const dayWishes = useMemo(
    () => (showWishes ? [...wishesForPerson(personId, monthDates(month), wishes, [], { notes: seeNotes })].sort((a, b) => a[0].localeCompare(b[0])) : []),
    [showWishes, personId, month, wishes, seeNotes],
  );
  const myStanding = showWishes ? standing.filter((s) => s.personId === personId) : [];
  const sub = showWishes ? submissions.find((s) => s.personId === personId && s.month === month) : undefined;

  if (!person || !stats) return null;
  const sign = (n: number) => `${n > 0 ? '+' : ''}${n}`;
  return (
    <aside className="sch-drawer" aria-label={`Podatki osebe ${person.displayName}`} ref={ref} tabIndex={-1}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="row sch-dialog-head">
        <h3>{person.displayName}</h3>
        <button type="button" className="small" onClick={onClose}>Zapri</button>
      </div>
      <p className="note">{CATEGORY[person.category]}, {person.employmentPct} % zaposlitve, enote: {person.units.join(', ')}{person.independent ? '' : ', nesamostojno'}</p>

      {showBalance && <div className="panel">
        <h3>Saldo</h3>
        <div className={`big ${stats.balance < 0 ? 'red' : ''}`}>{sign(stats.balance)} h</div>
        <p className="note">{formatMonth(month)}, {versionLabel}</p>
        <div className="kv">
          <span>Razpisane ure</span><b>{stats.hours}</b>
          {stats.elsewhere > 0 && <><span>Ure drugje (kroženje)</span><b>{stats.elsewhere}</b></>}
          <span>Obveza ({person.employmentPct} %)</span><b>{stats.obligation}</b>
          {carry && <><span>Prenos iz {carry.months === 1 ? 'prejšnjega meseca' : `prejšnjih ${carry.months} mesecev`}</span><b className={carry.balance < 0 ? 'red' : ''}>{sign(carry.balance)}</b>
            <span>Skupaj s prenosom</span><b>{sign(round1(carry.balance + stats.balance))}</b></>}
        </div>
        {isAdmin && <div className="sch-else">
          <label htmlFor="sch-else-h"><b>Ure drugje ta mesec</b></label>
          <p className="note">Kroženje ali delo na drugem oddelku, ki ga ni v urnikih aplikacije. Šteje v saldo in v predlog urnika.</p>
          <div className="row">
            <input id="sch-else-h" inputMode="decimal" value={elseHours} onChange={(e) => setElseHours(e.target.value)} placeholder="0" aria-invalid={!elseValid} style={{ width: 80 }} />
            <span>h</span>
            <input aria-label="Opomba k uram drugje" value={elseText} onChange={(e) => setElseText(e.target.value)} placeholder="Npr. OIIM Ptuj" style={{ flex: 1, minWidth: 0 }} />
          </div>
          {elseNote && <p className="note">{elseNote}</p>}
          <div className="row">
            <button type="button" className="small" disabled={!elseValid || (elseValue === elsewhere && elseText.trim() === elseNote)} onClick={saveElsewhere}>Shrani ure drugje</button>
            {!elseValid && <span className="red">Vpiši število ur od 0 do 400.</span>}
          </div>
        </div>}
      </div>}

      <div className="panel">
        <h3>Statistika meseca</h3>
        <div className="kv">
          <span>Izmene</span><b>{stats.shifts}</b>
          <span>Nočne</span><b>{stats.nights}</b>
          <span>Vikend izmene</span><b>{stats.weekendShifts}</b>
          <span>Praznične izmene</span><b>{stats.holidayShifts}</b>
          <span>Dnevi odsotnosti</span><b>{stats.absenceDays}</b>
        </div>
        {stats.unknownCodes.length > 0 && <p className="red">Neznane kode: {[...new Set(stats.unknownCodes)].join(', ')}</p>}
      </div>

      {showWishes && (
        <div className="panel">
          <h3>Želje za {formatMonth(month)}</h3>
          {sub ? (
            <p className="note">
              {sub.status === 'submitted' ? 'Oddano' : 'Osnutek, še ni oddano'}
              {sub.awayWholeMonth ? '. Ta mesec je odsoten/-na.' : ''}
              {sub.wantedShiftsMin != null || sub.wantedShiftsMax != null ? ` Želi ${sub.wantedShiftsMin ?? 0} do ${sub.wantedShiftsMax ?? '∞'} izmen.` : ''}
              {sub.wantedDayShifts != null || sub.wantedNightShifts != null ? `. Želi ${sub.wantedDayShifts ?? 0} dnevnih in ${sub.wantedNightShifts ?? 0} nočnih.` : ''}
              {sub.noOvertime ? ' Ne želi nadur.' : ''}
            </p>
          ) : <p className="note">Oddaja želja za ta mesec ni zabeležena.</p>}
          {dayWishes.length === 0 && myStanding.length === 0 && <p className="note">Ni želja po dnevih.</p>}
          <ul className="sch-wishlist">
            {dayWishes.map(([date, list]) => (
              <li key={date}><b>{WEEKDAYS_SHORT[weekday(date)]} {formatDate(date)}</b> {list.map((w) => describeWish(w)).join('; ')}</li>
            ))}
            {myStanding.map((s) => (
              <li key={s.id}><b>Trajno</b> {WISH_LABELS[s.type]}{s.weekday !== null ? `, vsak ${WEEKDAY_FULL[s.weekday]}` : ''}{s.weekendOnly ? ', ob vikendih' : ''}{seeNotes && s.note ? `: ${s.note}` : ''}</li>
            ))}
          </ul>
          {seeNotes && sub?.freeText && <p><b>Opomba za admina:</b> {sub.freeText}</p>}
        </div>
      )}

      {canEditNote && (
        <div className="panel">
          <h3><label htmlFor="sch-note">Opombe urednika</label></h3>
          <textarea id="sch-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Npr. dogovor o številu nočnih, mentor, omejitve."
            style={{ width: '100%' }} />
          <div className="row">
            <button type="button" className="small" disabled={note === (person.scheduleNote ?? '')}
              onClick={() => db.upsert('persons', { ...person, scheduleNote: note.trim() || undefined })}>Shrani opombo</button>
            <span className="note">Vidijo jo samo uredniki urnika.</span>
          </div>
        </div>
      )}
    </aside>
  );
}
