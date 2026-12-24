// Annual leave entitlement: "Dodeljen v 2027" + "Ostalo iz 2026" (decision 24. 12. 2026).
// available = allocated + carry-over; the carry-over from 2026 is used FIRST.
// Old data stays valid: without the new fields the person has `annualLeaveDays` (or the default) and no carry-over.
import type { ISODate, Person } from './types';

/** The year the two fields belong to. */
export const LEAVE_YEAR = 2027;
/**
 * assumption: true. Carry-over is spent before the allocated days. The last day on which carry-over may still be used;
 * null = no deadline is enforced (until the client confirms one; proposal: 30. 6. 2027, the usual statutory limit).
 */
export const LEAVE_RULES: { carryOverFirst: boolean; carryOverDeadline: ISODate | null } = { carryOverFirst: true, carryOverDeadline: null };

export const DEFAULT_ANNUAL_LEAVE_DAYS = 25;

export interface LeaveEntitlement {
  allocated: number;
  carryOver: number;
  /** allocated + carry-over */
  available: number;
  /** true = nothing was entered (the default quota is used) */
  assumed: boolean;
  /** true = the two new fields are in use for this year */
  split: boolean;
}

type P = Pick<Person, 'annualLeaveDays' | 'leaveAllocated2027' | 'leaveCarryOver2026'>;

/** Entitlement for a year. The new fields apply to LEAVE_YEAR only; any other year (and a person without them) uses `annualLeaveDays`. */
export function leaveEntitlement(person: P, year: number): LeaveEntitlement {
  const hasNew = year === LEAVE_YEAR && (person.leaveAllocated2027 !== undefined || person.leaveCarryOver2026 !== undefined);
  if (hasNew) {
    const allocated = person.leaveAllocated2027 ?? person.annualLeaveDays ?? DEFAULT_ANNUAL_LEAVE_DAYS;
    const carryOver = person.leaveCarryOver2026 ?? 0;
    return { allocated, carryOver, available: allocated + carryOver, assumed: person.leaveAllocated2027 === undefined && person.annualLeaveDays === undefined, split: true };
  }
  const allocated = person.annualLeaveDays ?? DEFAULT_ANNUAL_LEAVE_DAYS;
  return { allocated, carryOver: 0, available: allocated, assumed: person.annualLeaveDays === undefined, split: false };
}

export interface LeaveUse {
  usedFromCarry: number;
  usedFromAllocated: number;
  remainingCarry: number;
  remainingAllocated: number;
  /** Carry-over that lapsed because the deadline passed (always 0 without a deadline). */
  expiredCarry: number;
}

/** Splits used leave days (dates, ascending or not) between the carry-over (first) and the allocated days. */
export function splitLeaveUse(ent: Pick<LeaveEntitlement, 'allocated' | 'carryOver'>, usedDates: ISODate[], today?: ISODate): LeaveUse {
  const dates = [...usedDates].sort();
  const dl = LEAVE_RULES.carryOverDeadline;
  const early = LEAVE_RULES.carryOverFirst ? dates.filter((d) => !dl || d <= dl).length : 0;
  const usedFromCarry = Math.min(ent.carryOver, early);
  const usedFromAllocated = dates.length - usedFromCarry;
  const expiredCarry = dl && today && today > dl ? ent.carryOver - usedFromCarry : 0;
  return {
    usedFromCarry, usedFromAllocated,
    remainingCarry: ent.carryOver - usedFromCarry - expiredCarry,
    remainingAllocated: ent.allocated - usedFromAllocated,
    expiredCarry,
  };
}
