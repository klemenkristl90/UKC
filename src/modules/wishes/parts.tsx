// Shared pieces of the wishes module: calendar, obligation counter, read-only submission summary.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTable } from '@/data/db';
import { addDays, addMonths, dayOf, formatDate, formatMonth, isWeekend, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import type { Holiday, ISODate, Person, WishSubmission, YearMonth } from '@/domain/types';
import {
  altGroups, calendarWeeks, dateRange, effectiveWishes, expandStandingWishes, obligationCounter,
  publishedBalance, WISH_ASSUMPTIONS, WISH_TYPES, wishInfo, type EffectiveWish, type StandingOccurrence,
} from '@/domain/wishes';

export const WEEKDAYS_LONG = ['ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota', 'nedelja'];
export const fmtH = (n: number) => `${String(n).replace('.', ',')} h`;
export const shortDate = (d: ISODate) => `${dayOf(d)}. ${Number(d.slice(5, 7))}.`;

/** Everything the calendar needs for one person and month, read from the tables. */
export function usePersonMonth(personId: string, month: YearMonth) {
  const wishes = useTable('wishes');
  const standingWishes = useTable('standingWishes');
  const holidays = useTable('holidays');
  return useMemo(() => {
    const effective = effectiveWishes(personId, month, wishes, standingWishes, holidays);
    const standing = expandStandingWishes(personId, month, standingWishes, holidays);
    const groups = altGroups(effective.filter((w) => w.source === 'manual'));
    return { effective, standing, groups, holidays };
  }, [personId, month, wishes, standingWishes, holidays]);
}

export function wishText(w: Pick<EffectiveWish, 'type' | 'label' | 'from' | 'to'>): string {
  const info = wishInfo(w.type);
  if (w.type !== 'EXT') return info.label;
  const time = w.from || w.to ? ` ${w.from ?? ''}–${w.to ?? ''}` : '';
  return `${w.label || info.label}${time}`;
}

interface CalendarProps {
  month: YearMonth;
  holidays: Holiday[];
  effective: EffectiveWish[];
  standing: StandingOccurrence[];
  groups: ReturnType<typeof altGroups>;
  readOnly?: boolean;
  /** Touch-friendly range: first tap = start, second tap = end. */
  rangeMode?: boolean;
  selected?: ISODate | null;
  onApply?: (dates: ISODate[]) => void;
  onErase?: (dates: ISODate[]) => void;
  onSelect?: (date: ISODate) => void;
}

export function WishCalendar(p: CalendarProps) {
  const weeks = useMemo(() => calendarWeeks(p.month), [p.month]);
  const first = `${p.month}-01`;
  const [focusDate, setFocusDate] = useState<ISODate>(first);
  const [anchor, setAnchor] = useState<ISODate | null>(null);
  const [rangeStart, setRangeStart] = useState<ISODate | null>(null);
  const [drag, setDrag] = useState<{ start: ISODate; end: ISODate } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const cells = useRef(new Map<ISODate, HTMLButtonElement>());
  const applyRef = useRef(p.onApply);
  applyRef.current = p.onApply;

  useEffect(() => { if (!p.rangeMode) setRangeStart(null); }, [p.rangeMode]);

  // Mouse drag across days: finish on pointer release anywhere on the page.
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging) return;
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (d && d.start !== d.end) { applyRef.current?.(dateRange(d.start, d.end)); setAnchor(d.end); }
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, [dragging]);

  const preview = new Set<ISODate>(drag && drag.start !== drag.end ? dateRange(drag.start, drag.end) : rangeStart ? [rangeStart] : []);
  const letterOf = new Map<string, string>(p.groups.map((g) => [g.id, g.letter]));

  const click = (date: ISODate, shift: boolean) => {
    setFocusDate(date);
    p.onSelect?.(date);
    if (p.readOnly) return;
    if (shift && anchor) { p.onApply?.(dateRange(anchor, date)); setAnchor(date); return; }
    if (p.rangeMode) {
      if (!rangeStart) { setRangeStart(date); return; }
      p.onApply?.(dateRange(rangeStart, date));
      setRangeStart(null); setAnchor(date);
      return;
    }
    p.onApply?.([date]);
    setAnchor(date);
  };
  const move = (from: ISODate, by: number) => {
    const to = addDays(from, by);
    if (!to.startsWith(p.month)) return;
    setFocusDate(to);
    cells.current.get(to)?.focus();
  };

  return (
    <div className={`wi-cal ${p.readOnly ? 'wi-ro' : ''}`} role="group" aria-label={`Koledar želja, ${formatMonth(p.month)}`}>
      {WEEKDAYS_SHORT.map((d, i) => <div key={d} className={`wi-dn ${i >= 5 ? 'wi-we' : ''}`} aria-hidden="true">{d}</div>)}
      {weeks.flat().map((date, i) => {
        if (!date) return <div key={`pad${i}`} className="wi-pad" />;
        const day = p.effective.filter((w) => w.date === date);
        const w = day[0];
        const cancelled = !w && p.standing.some((s) => s.date === date && s.cancelled);
        const hol = p.holidays.find((h) => h.date === date);
        const info = w ? wishInfo(w.type) : null;
        const letter = w?.altGroup ? letterOf.get(w.altGroup) : undefined;
        const cls = [
          'wi-day', isWeekend(date) ? 'wi-we' : '', hol ? 'wi-hol' : '',
          info ? `wi-t-${info.tone}` : '', w?.source === 'standing' ? 'wi-standing' : '',
          w && w.priority === 'must' ? 'wi-must' : '', preview.has(date) ? 'wi-sel' : '',
          p.selected === date ? 'wi-cur' : '',
        ].filter(Boolean).join(' ');
        const aria = [
          `${WEEKDAYS_LONG[weekday(date)]}, ${formatDate(date)}`,
          hol ? `praznik: ${hol.name}` : '',
          w ? `${wishText(w)}${w.source === 'standing' ? ' (trajna želja)' : ''}, ${w.priority === 'must' ? 'nujno' : 'zaželeno'}` : cancelled ? 'trajna želja preklicana' : 'brez želje',
          letter ? `alternativa ${letter}` : '',
        ].filter(Boolean).join(', ');
        return (
          <button
            key={date} type="button" className={cls} aria-label={aria} title={hol ? hol.name : undefined}
            tabIndex={date === focusDate ? 0 : -1}
            ref={(el) => { if (el) cells.current.set(date, el); else cells.current.delete(date); }}
            onClick={(e) => click(date, e.shiftKey)}
            onFocus={() => setFocusDate(date)}
            onPointerDown={(e) => {
              if (p.readOnly || p.rangeMode || e.shiftKey || e.button !== 0 || e.pointerType === 'touch') return;
              setDrag({ start: date, end: date });
            }}
            onPointerEnter={() => { if (dragRef.current) setDrag({ start: dragRef.current.start, end: date }); }}
            onKeyDown={(e) => {
              const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
              if (by) { e.preventDefault(); move(date, by); return; }
              if ((e.key === 'Delete' || e.key === 'Backspace') && !p.readOnly) { e.preventDefault(); p.onErase?.([date]); p.onSelect?.(date); }
            }}
          >
            <span className="wi-top">
              <span className="wi-d">{dayOf(date)}</span>
              {letter && <span className="wi-alt" aria-hidden="true">{letter}</span>}
            </span>
            {w && info && (
              <span className="wi-w">
                {w.source === 'standing' && <span aria-hidden="true">↻ </span>}
                <span className="wi-code">{info.code}</span>
                <span className="wi-long">{wishText(w)}</span>
                {day.length > 1 && <span className="wi-more"> +{day.length - 1}</span>}
              </span>
            )}
            {!w && cancelled && <span className="wi-w wi-off" aria-hidden="true">↻ preklicano</span>}
            {!w && !cancelled && hol && <span className="wi-w wi-holname">praznik</span>}
          </button>
        );
      })}
    </div>
  );
}

export function CalendarLegend({ groups }: { groups: ReturnType<typeof altGroups> }) {
  return (
    <>
      {groups.length > 0 && (
        <ul className="wi-altlist">
          {groups.map((g) => (
            <li key={g.id}><span className="wi-alt">{g.letter}</span> eden od teh dni: <b>{g.dates.map(shortDate).join(', ')}</b> ({wishInfo(g.type).label})</li>
          ))}
        </ul>
      )}
      <p className="note wi-legend">
        <span className="wi-key wi-key-must" /> črta zgoraj = nujno · <span className="wi-key wi-key-standing" /> črtkan rob in ↻ = trajna želja (predlog) · rdeča številka = praznik
      </p>
    </>
  );
}

/** Carry-over from the previous month's published schedule (null when there is none). */
export function useCarryOver(person: Person, month: YearMonth): number | null {
  const versions = useTable('versions');
  const assignments = useTable('assignments');
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  return useMemo(
    () => publishedBalance(person, addMonths(month, -1), versions, assignments, types, holidays),
    [person, month, versions, assignments, types, holidays],
  );
}

export function useCounter(person: Person, month: YearMonth, effective: EffectiveWish[]) {
  const holidays = useTable('holidays');
  const carryOver = useCarryOver(person, month);
  return useMemo(
    () => obligationCounter({ month, employmentPct: person.employmentPct, holidays, wishes: effective, carryOver }),
    [month, person.employmentPct, holidays, effective, carryOver],
  );
}

export function CounterPanel({ person, month, effective, submission }: {
  person: Person; month: YearMonth; effective: EffectiveWish[]; submission?: WishSubmission;
}) {
  const holidays = useTable('holidays');
  const c = useCounter(person, month, effective);
  const prev = formatMonth(addMonths(month, -1)).split(' ')[0];
  const monthHolidays = holidays.filter((h) => h.date.startsWith(month));
  const perDay = WISH_ASSUMPTIONS.leaveHoursPerDay;
  const counts = WISH_TYPES.map((t) => [t, effective.filter((w) => w.type === t.type).length] as const).filter(([, n]) => n > 0);
  const wanted = (submission?.wantedDayShifts ?? 0) + (submission?.wantedNightShifts ?? 0);
  const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtH(Math.abs(n))}`;
  return (
    <aside className="panel wi-counter" aria-label="Števec obveze">
      <h3 style={{ marginTop: 0 }}>Števec obveze</h3>
      {submission?.awayWholeMonth ? (
        <p><b>Ta mesec te ni.</b> Izmen ti ne razpišemo.</p>
      ) : (
        <>
          <div className="big">{c.shiftsMissing}</div>
          <div>{c.shiftsMissing === 1 ? 'izmena' : c.shiftsMissing === 2 ? 'izmeni' : c.shiftsMissing === 3 || c.shiftsMissing === 4 ? 'izmene' : 'izmen'} po 12 h do polne obveze</div>
        </>
      )}
      <div className="kv">
        <span>Delovni dnevi</span><b>{c.workingDays}</b>
        <span>Prazniki{monthHolidays.length ? ` (${monthHolidays.map((h) => shortDate(h.date)).join(', ')})` : ''}</span><b>{c.holidays}</b>
        <span>Delež zaposlitve</span><b>{person.employmentPct} %</b>
        <span>Obveza ({c.workingDays} × 8 h × {person.employmentPct} %)</span><b>{fmtH(c.obligation)}</b>
        <span>Dopust iz želja ({c.leaveDays} × {perDay} h)</span><b>{c.leaveDays ? `−${fmtH(c.leaveDays * perDay)}` : fmtH(0)}</b>
        {c.educationDays > 0 && <><span>Izobraževanje SI ({c.educationDays} × {perDay} h)</span><b>−{fmtH(c.educationDays * perDay)}</b></>}
        <span>Prenos salda iz meseca {prev}</span>
        <b className={c.carryOver !== null && c.carryOver < 0 ? 'red' : ''}>{c.carryOver === null ? 'ni objavljenega urnika' : signed(c.carryOver)}</b>
        <span><b>Še za razpis</b></span><b>{fmtH(Math.max(0, c.remainingHours))}</b>
      </div>
      {c.remainingHours < 0 && <p className="note">Obveza je že presežena za {fmtH(-c.remainingHours)}.</p>}
      {wanted > 0 && !submission?.awayWholeMonth && (
        <p className="note">Želiš {submission?.wantedDayShifts ?? 0} dnevnih in {submission?.wantedNightShifts ?? 0} nočnih ({wanted} skupaj); do obveze jih manjka {c.shiftsMissing}.</p>
      )}
      <p className="note">
        <span className="badge">predpostavka</span> Dan dopusta in izobraževanja šteje {perDay} h kot v Excel urniku (kadrovski sistem šteje 8 h), šteje samo na delovni dan. Presežek iz prejšnjega meseca zmanjša, primanjkljaj poveča število izmen.
      </p>
      <h3>Moje želje</h3>
      {counts.length === 0 ? <p className="note">Še ni želja.</p> : (
        <div className="kv">{counts.map(([t, n]) => <span key={t.type} style={{ display: 'contents' }}><span><span className={`wi-chip wi-t-${t.tone}`}>{t.code}</span> {t.label}</span><b>{n}</b></span>)}</div>
      )}
    </aside>
  );
}

/** Read-only text of the submission fields. The confidential note is shown only when asked for. */
export function SubmissionSummary({ submission, showConfidential }: { submission?: WishSubmission; showConfidential?: boolean }) {
  const s = submission;
  if (!s) return <p className="note">Oddaje še ni.</p>;
  return (
    <div className="kv wi-summary">
      <span>Kje krožim</span><b>{s.rotationPlace || '–'}</b>
      <span>Želeno število dnevnih izmen</span><b>{s.wantedDayShifts ?? '–'}</b>
      <span>Želeno število nočnih izmen</span><b>{s.wantedNightShifts ?? '–'}</b>
      <span>Ne želim nadur</span><b>{s.noOvertime ? 'da' : 'ne'}</b>
      <span>Ta mesec me ni</span><b>{s.awayWholeMonth ? 'da' : 'ne'}</b>
      <span>Sporočilo</span><b className="wi-text">{s.freeText || '–'}</b>
      {showConfidential && <><span>Zaupna opomba (vidi samo admin)</span><b className="wi-text wi-conf">{s.confidentialNote || '–'}</b></>}
    </div>
  );
}
