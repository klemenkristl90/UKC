// "Moje stanje": leave days and hours balance today. Shown in Moj urnik and at the top of Moja statistika.
// Only the person's own numbers (or the admin's view of someone else), see canSeeBalance in domain/permissions.ts.
import { elsewhereHours } from '@/domain/hours';
import { useMemo } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { canSeeBalance } from '@/domain/permissions';
import { isRostered } from '@/domain/persons';
import { currentStatus } from '@/domain/status';
import type { Person } from '@/domain/types';
import { num, signed, usePublished } from './ui';
import { today } from './published';

/** Hours balance is shown to the owner and the superadmin (canSeeBalance), and only for a person who is on the roster: Vodja UC has no hours obligation. */
export function useBalanceVisible(person: Person): boolean {
  const { isAdmin, person: me } = useSession();
  return canSeeBalance(isAdmin, me?.id, person.id) && (isAdmin || isRostered(person));
}

export function StatusPanel({ person, compact = false }: { person: Person; compact?: boolean }) {
  const mine = useSession().person?.id === person.id;
  const seeBalance = useBalanceVisible(person);
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const { assignments } = usePublished();
  const adjustments = useTable('timeAdjustments');
  const t = today();
  const st = useMemo(
    () => currentStatus(person, assignments.filter((a) => a.personId === person.id), types, holidays, t, (m) => elsewhereHours(adjustments, person.id, m)),
    [person, assignments, types, holidays, t, adjustments],
  );
  const total = Math.max(st.leave.start, 1);
  const usedPct = Math.min(100, (st.leave.used / total) * 100);
  const plannedPct = Math.min(100 - usedPct, (st.leave.planned / total) * 100);
  return (
    <div className={`panel status-panel ${compact ? 'compact' : ''}`} aria-label="Moje stanje dopusta in ur">
      <h3>{mine ? 'Moje stanje danes' : `Stanje danes: ${person.displayName}`}</h3>
      <div className="status-grid">
        <div className="status-card">
          <div className="ot-label">Dopust</div>
          <div className="big">{st.leave.remaining} <small>dni</small></div>
          <div className="status-bar" role="img" aria-label={`Porabljeno ${st.leave.used}, načrtovano ${st.leave.planned} od ${st.leave.start} dni`}>
            <span className="used" style={{ width: `${usedPct}%` }} /><span className="planned" style={{ width: `${plannedPct}%` }} />
          </div>
          <div className="note">porabljeno {st.leave.used}{st.leave.planned > 0 ? `, načrtovano še ${st.leave.planned} (po načrtu ostane ${st.leave.afterPlanned})` : ''}</div>
          {st.leave.split && <div className="note">Dodeljeno {st.leave.allocated} + ostalo iz 2026 {st.leave.carryOver} = {st.leave.start} dni. Najprej se porabi ostanek iz 2026: ostane {st.leave.remainingCarry} (2026) + {st.leave.remainingAllocated} (2027).</div>}
        </div>
        {seeBalance && <div className="status-card">
          <div className="ot-label">Ure</div>
          <div className={`big ${st.hoursBalance < 0 ? 'red' : ''}`}>{signed(st.hoursBalance)} <small>h</small></div>
          <div className="note">{st.hoursBalance < 0 ? 'primanjkljaj do danes' : 'presežek do danes'}: {num(st.hours)} h opravljenih, obveza {num(st.obligation)} h</div>
        </div>}
      </div>
      {st.openingAssumed && <p className="note">Začetno stanje še ni vneseno: štetje od 1. 1. z {person.annualLeaveDays ?? 25} dnevi dopusta in 0 h. Admin ga vnese pri uporabniku.</p>}
    </div>
  );
}

/** Always visible in the header: days of leave left and hours balance. Link to the statistics. */
export function StatusChips({ person }: { person: Person }) {
  const seeBalance = useBalanceVisible(person);
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const { assignments } = usePublished();
  const adjustments = useTable('timeAdjustments');
  const t = today();
  const st = useMemo(
    () => currentStatus(person, assignments.filter((a) => a.personId === person.id), types, holidays, t, (m) => elsewhereHours(adjustments, person.id, m)),
    [person, assignments, types, holidays, t, adjustments],
  );
  const hours = `${st.hoursBalance > 0 ? '+' : ''}${num(st.hoursBalance)}`;
  return (
    <a className="status-chips" href="#statistika" title={`Dopust: ostane ${st.leave.remaining} dni (porabljeno ${st.leave.used}).${seeBalance ? ` Ure: ${hours} h do danes.` : ''}`}
      aria-label={`Ostane ${st.leave.remaining} dni dopusta${seeBalance ? `, saldo ur ${hours}` : ''}`}>
      <span className="chip" aria-hidden="true">🌴 {st.leave.remaining}</span>
      {seeBalance && <span className={`chip ${st.hoursBalance < 0 ? 'neg' : ''}`} aria-hidden="true">⏱ {hours}</span>}
    </a>
  );
}
