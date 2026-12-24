// Read-side mapping of wishes for the schedule grid: which wishes apply on a day,
// which background the cell gets and whether an entry goes against a wish.
import type { ISODate, ShiftType, StandingWish, Wish, WishType } from './types';
import { weekday } from './dates';
import { isValidWish } from './wishes';

export interface DayWish {
  type: WishType;
  priority: 'must' | 'nice';
  /** Comes from a standing (profile) wish. */
  standing: boolean;
  label?: string;
  note?: string;
  from?: string;
  to?: string;
  altGroup?: string;
}

export const WISH_LABELS: Record<WishType, string> = {
  WD: 'želi dnevno', WN: 'želi nočno', X: 'ne more', XD: 'ne dnevne', XN: 'ne nočne', F: 'prosi za prosto',
  LD: 'dopust', SI: 'izobraževanje', BS: 'bolniška', KU: 'koriščenje ur', EXT: 'zunanja obveznost', MENTOR: 'mentorski dan',
};

function standingApplies(s: StandingWish, date: ISODate): boolean {
  const wd = weekday(date);
  if (s.weekendOnly && wd < 5) return false;
  return s.weekday === null || s.weekday === wd;
}

/** Wishes of one person per day of the given dates (dated wishes first, then standing ones). */
export function wishesForPerson(
  personId: string, dates: ISODate[], wishes: Wish[], standing: StandingWish[],
  /** Notes are private (owner and superadmin only); callers pass true only when that holds. */
  opts: { notes?: boolean } = {},
): Map<ISODate, DayWish[]> {
  const out = new Map<ISODate, DayWish[]>();
  const inRange = new Set(dates);
  const push = (date: ISODate, w: DayWish) => {
    const cur = out.get(date);
    if (cur) { if (!cur.some((c) => c.type === w.type)) cur.push(w); } else out.set(date, [w]);
  };
  for (const w of wishes) {
    if (w.personId !== personId || !inRange.has(w.date) || !isValidWish(w)) continue;
    push(w.date, { type: w.type, priority: w.priority, standing: false, label: w.label, note: opts.notes ? w.note : undefined, from: w.from, to: w.to, altGroup: w.altGroup });
  }
  const mine = standing.filter((s) => s.personId === personId && isValidWish({ type: s.type, date: '2000-01-01' }));
  if (mine.length) {
    for (const date of dates) {
      for (const s of mine) if (standingApplies(s, date)) push(date, { type: s.type, priority: 'must', standing: true, note: opts.notes ? s.note : undefined });
    }
  }
  return out;
}

export type WishTone = 'no' | 'want' | 'free' | 'away';

const TONE: Record<WishType, WishTone> = {
  X: 'no', XD: 'no', XN: 'no', WD: 'want', WN: 'want', F: 'free', LD: 'away', SI: 'away', BS: 'away', KU: 'away', EXT: 'away', MENTOR: 'away',
};
const TONE_ORDER: WishTone[] = ['no', 'away', 'free', 'want'];

/** Cell background: reddish = cannot, green = wants, yellow = free please, blue = leave / education / external. */
export function wishTone(list: DayWish[] | undefined): WishTone | null {
  if (!list?.length) return null;
  const tones = list.map((w) => TONE[w.type]);
  return TONE_ORDER.find((t) => tones.includes(t)) ?? null;
}

export interface WishViolation {
  /** A 'must' wish that forbids the entry (solid frame); otherwise a softer mismatch (dashed). */
  hard: boolean;
  message: string;
}

/** Does this shift type on this day go against the person's wishes? Absences and 'other' codes never do. */
export function wishViolation(list: DayWish[] | undefined, t: Pick<ShiftType, 'kind' | 'isNight' | 'code'> | undefined): WishViolation | null {
  if (!list?.length || !t || t.kind !== 'shift') return null;
  let found: WishViolation | null = null;
  for (const w of list) {
    let message: string | null = null;
    let forbids = true;
    switch (w.type) {
      case 'X': message = `ne more, vpisano ${t.code}`; break;
      case 'LD': case 'SI': case 'BS': case 'KU': message = `${WISH_LABELS[w.type]}, vpisano ${t.code}`; break;
      case 'F': message = `prosi za prosto, vpisano ${t.code}`; forbids = false; break;
      case 'XD': if (!t.isNight) message = `ne dnevne, vpisano ${t.code}`; break;
      case 'XN': if (t.isNight) message = `ne nočne, vpisano ${t.code}`; break;
      case 'WD': if (t.isNight) { message = `želi dnevno, vpisano ${t.code}`; forbids = false; } break;
      case 'WN': if (!t.isNight) { message = `želi nočno, vpisano ${t.code}`; forbids = false; } break;
      default: break;
    }
    if (!message) continue;
    const v = { hard: forbids && w.priority === 'must', message };
    if (v.hard) return v;
    found ??= v;
  }
  return found;
}

/** Does a change of a cell go against the person's wishes? `next` = the new shift type (undefined = the cell is emptied
 *  or gets an unknown code), `prev` = what is there now. Emptying a shift the person asked for counts too. */
export function wishConflict(list: DayWish[] | undefined, next: Pick<ShiftType, 'kind' | 'isNight' | 'code'> | undefined, prev: Pick<ShiftType, 'kind' | 'isNight' | 'code'> | undefined): WishViolation | null {
  if (!list?.length) return null;
  if (next) return wishViolation(list, next);
  if (!prev || prev.kind !== 'shift') return null;
  const asked = list.find((w) => (w.type === 'WD' && !prev.isNight) || (w.type === 'WN' && prev.isNight));
  return asked ? { hard: asked.priority === 'must', message: `${WISH_LABELS[asked.type]}, izmena ${prev.code} bi bila odstranjena` } : null;
}

export function describeWish(w: DayWish): string {
  let s = WISH_LABELS[w.type];
  if (w.label) s += ` (${w.label})`;
  if (w.from || w.to) s += ` ${w.from ?? ''}–${w.to ?? ''}`;
  if (w.standing) s += ', trajna želja';
  else if (w.priority === 'nice') s += ', zaželeno';
  if (w.altGroup) s += ', ena od alternativ';
  if (w.note) s += `: ${w.note}`;
  return s;
}
