// Shared pieces of the wishes module: calendar, obligation counter, read-only submission summary.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTable } from '@/data/db';
import { today } from './today';
import { addDays, addMonths, dayOf, formatDate, formatMonth, isWeekend, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import type { Holiday, ISODate, MonthPeriod, Person, WishSubmission, YearMonth } from '@/domain/types';
import {
  calendarWeeks, dateRange, effectiveWishes, expandStandingWishes, obligationCounter,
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
    return { effective, standing, holidays };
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
  readOnly?: boolean;
  /** Days selected for the next action (multi-select; tap toggles, Shift+click and mouse drag select a range). */
  selection?: Set<ISODate>;
  /** Day shown in the detail block (last touched). */
  current?: ISODate | null;
  onToggle?: (date: ISODate) => void;
  /** Adds the days of a range to the selection. */
  onRange?: (dates: ISODate[]) => void;
  onClear?: () => void;
  onCurrent?: (date: ISODate) => void;
}

export function WishCalendar(p: CalendarProps) {
  const weeks = useMemo(() => calendarWeeks(p.month), [p.month]);
  const first = `${p.month}-01`;
  const [focusDate, setFocusDate] = useState<ISODate>(first);
  const [anchor, setAnchor] = useState<ISODate | null>(null);
  const [drag, setDrag] = useState<{ start: ISODate; end: ISODate } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const cells = useRef(new Map<ISODate, HTMLButtonElement>());
  const rangeRef = useRef(p.onRange);
  rangeRef.current = p.onRange;

  // Mouse drag across days: finish on pointer release anywhere on the page.
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging) return;
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (d && d.start !== d.end) { rangeRef.current?.(dateRange(d.start, d.end)); setAnchor(d.end); }
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, [dragging]);

  const preview = new Set<ISODate>(drag && drag.start !== drag.end ? dateRange(drag.start, drag.end) : []);
  const selected = p.selection ?? new Set<ISODate>();

  const click = (date: ISODate, shift: boolean) => {
    setFocusDate(date);
    p.onCurrent?.(date);
    if (p.readOnly) return;
    if (shift && anchor) { p.onRange?.(dateRange(anchor, date)); setAnchor(date); return; }
    p.onToggle?.(date);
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
        const isSel = selected.has(date) || preview.has(date);
        const cls = [
          'wi-day', isWeekend(date) ? 'wi-we' : '', hol ? 'wi-hol' : '',
          info ? `wi-t-${info.tone}` : '', w?.source === 'standing' ? 'wi-standing' : '',
          w && w.priority === 'must' ? 'wi-must' : '', isSel ? 'wi-sel' : '',
          p.current === date ? 'wi-cur' : '',
        ].filter(Boolean).join(' ');
        const aria = [
          `${WEEKDAYS_LONG[weekday(date)]}, ${formatDate(date)}`,
          hol ? `praznik: ${hol.name}` : '',
          w ? `${wishText(w)}${w.source === 'standing' ? ' (trajna želja)' : ''}` : cancelled ? 'trajna želja preklicana' : 'brez želje',
        ].filter(Boolean).join(', ');
        return (
          <button
            key={date} type="button" className={cls} aria-label={aria} title={hol ? hol.name : undefined}
            aria-pressed={p.readOnly ? undefined : isSel}
            tabIndex={date === focusDate ? 0 : -1}
            ref={(el) => { if (el) cells.current.set(date, el); else cells.current.delete(date); }}
            onClick={(e) => click(date, e.shiftKey)}
            onFocus={() => setFocusDate(date)}
            onPointerDown={(e) => {
              if (p.readOnly || e.shiftKey || e.button !== 0 || e.pointerType === 'touch') return;
              setDrag({ start: date, end: date });
            }}
            onPointerEnter={() => { if (dragRef.current) setDrag({ start: dragRef.current.start, end: date }); }}
            onKeyDown={(e) => {
              const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
              if (by) { e.preventDefault(); move(date, by); return; }
              if (e.key === 'Escape' && !p.readOnly && selected.size) { e.preventDefault(); e.stopPropagation(); p.onClear?.(); }
            }}
          >
            <span className="wi-top">
              <span className="wi-d">{dayOf(date)}</span>
              {isSel && <span className="wi-tick" aria-hidden="true">✓</span>}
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

export function CalendarLegend() {
  return (
    <p className="note wi-legend">
      <span className="wi-key wi-key-must" /> črta zgoraj = nujno · <span className="wi-key wi-key-standing" /> črtkan rob in ↻ = trajna želja (predlog) · rdeča številka = praznik
    </p>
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
        {c.sickDays > 0 && <><span>Bolniška BS ({c.sickDays} × {perDay} h)</span><b>−{fmtH(c.sickDays * perDay)}</b></>}
        <span>Prenos salda iz meseca {prev}</span>
        <b className={c.carryOver !== null && c.carryOver < 0 ? 'red' : ''}>{c.carryOver === null ? 'ni objavljenega urnika' : signed(c.carryOver)}</b>
        <span><b>Še za razpis</b></span><b>{fmtH(Math.max(0, c.remainingHours))}</b>
      </div>
      {c.remainingHours < 0 && <p className="note">Obveza je že presežena za {fmtH(-c.remainingHours)}.</p>}
      {wanted > 0 && !submission?.awayWholeMonth && (
        <p className="note">Želiš {submission?.wantedDayShifts ?? 0} dnevnih in {submission?.wantedNightShifts ?? 0} nočnih ({wanted} skupaj); do obveze jih manjka {c.shiftsMissing}.</p>
      )}
      <p className="note">
        <span className="badge">predpostavka</span> Dan dopusta, izobraževanja in bolniške šteje {perDay} h kot v Excel urniku (kadrovski sistem šteje 8 h), šteje samo na delovni dan. Presežek iz prejšnjega meseca zmanjša, primanjkljaj poveča število izmen.
      </p>
      <h3>Moje želje</h3>
      {counts.length === 0 ? <p className="note">Še ni želja.</p> : (
        <div className="kv">{counts.map(([t, n]) => <span key={t.type} style={{ display: 'contents' }}><span><span className={`wi-chip wi-t-${t.tone}`}>{t.code}</span> {t.label}</span><b>{n}</b></span>)}</div>
      )}
    </aside>
  );
}

/** Read-only text of the submission fields. The note is shown only to the owner and the superadmin (`showNote`). */
export function SubmissionSummary({ submission, showNote }: { submission?: WishSubmission; showNote?: boolean }) {
  const s = submission;
  if (!s) return <p className="note">Oddaje še ni.</p>;
  return (
    <div className="kv wi-summary">
      <span>Želeno število dnevnih izmen</span><b>{s.wantedDayShifts ?? '–'}</b>
      <span>Želeno število nočnih izmen</span><b>{s.wantedNightShifts ?? '–'}</b>
      <span>Ne želim nadur</span><b>{s.noOvertime ? 'da' : 'ne'}</b>
      <span>Ta mesec me ni</span><b>{s.awayWholeMonth ? 'da' : 'ne'}</b>
      {showNote && <><span>Opomba za admina (vidi jo samo admin urnika)</span><b className="wi-text">{s.freeText || '–'}</b></>}
    </div>
  );
}

/** The month that is collecting wishes, otherwise the latest known one. */
export function defaultMonth(periods: MonthPeriod[]): YearMonth {
  const sorted = [...periods].sort((a, b) => a.month.localeCompare(b.month));
  return (sorted.find((p) => p.status === 'collecting') ?? sorted.find((p) => p.status === 'locked') ?? sorted[sorted.length - 1])?.month ?? today().slice(0, 7);
}

export function MonthSelect({ month, onChange }: { month: YearMonth; onChange: (m: YearMonth) => void }) {
  const periods = useTable('periods');
  const months = [...new Set([...periods.map((p) => p.month), month])].sort();
  return (
    <label className="wi-inline">
      <span className="note">Mesec</span>
      <select value={month} onChange={(e) => onChange(e.target.value)}>
        {months.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
      </select>
    </label>
  );
}
