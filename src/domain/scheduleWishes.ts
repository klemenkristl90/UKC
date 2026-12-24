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
  pick?: number;
  noConsecutive?: boolean;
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
    push(w.date, { type: w.type, priority: w.priority, standing: false, label: w.label, note: opts.notes ? w.note : undefined, from: w.from, to: w.to, altGroup: w.altGroup, pick: w.pick, noConsecutive: w.noConsecutive });
  }
  const mine = standing.filter((s) => s.personId === personId && isValidWish({ type: s.type, date: '2000-01-01' }));
  if (mine.length) {
    for (const date of dates) {
      for (const s of mine) if (standingApplies(s, date)) push(date, { type: s.type, priority: 'must', standing: true, note: opts.notes ? s.note : undefined });
    }
  }
  return out;
}

/**
 * Does work elsewhere ("EHP do 13.00", "FZV 8-12") keep the person from this shift? Without times the whole day is taken.
 * A day shift runs about 7:00-19:00 and a night shift from 19:00, so "do 13.00" blocks the day shift only.
 * assumption: true (the shift hours of the unit are not read here; the usual 7:00 and 19:00 are used).
 */
export function extBlocks(w: Pick<DayWish, 'from' | 'to'>, night: boolean): boolean {
  if (!w.from && !w.to) return true;
  const from = w.from ?? '00:00', to = w.to ?? '24:00';
  return night ? to > '19:00' : from < '19:00' && to > '07:00';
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
      case 'EXT': if (extBlocks(w, t.isNight)) message = `${w.label ? `${w.label}, ` : 'zunanja obveznost, '}vpisano ${t.code}`; break;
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
  if (w.altGroup) s += w.pick && w.pick > 1 ? `, ${w.pick} od alternativ${w.noConsecutive ? ', ne zaporedoma' : ''}` : ', ena od alternativ';
  if (w.note) s += `: ${w.note}`;
  return s;
}

export interface UnmetWish {
  personId: string;
  /** Day of the wish, or the first day of an alternative group. */
  date: ISODate;
  type: WishType;
  hard: boolean;
  /** What stands in the schedule instead (code), when something does. */
  code?: string;
  message: string;
}

/**
 * Wishes the schedule does not meet, for the check before publishing: an entry that goes against a wish, a wanted
 * day or night shift that was not given, and alternatives ("2 of these days") where fewer were given than asked.
 * Only wishes of the people in `people` and only 'must' ones count as hard; soft ones are listed after them.
 */
export function unmetWishes(inp: {
  dates: ISODate[];
  people: string[];
  wishes: Map<string, Map<ISODate, DayWish[]>>;
  entries: { personId: string; date: ISODate; code: string }[];
  types: Pick<ShiftType, 'code' | 'kind' | 'isNight'>[];
}): UnmetWish[] {
  const type = new Map(inp.types.map((t) => [t.code, t]));
  const at = new Map(inp.entries.map((e) => [`${e.personId}|${e.date}`, e.code]));
  const out: UnmetWish[] = [];
  for (const personId of inp.people) {
    const days = inp.wishes.get(personId);
    if (!days) continue;
    const groups = new Map<string, { dates: ISODate[]; w: DayWish }>();
    for (const date of inp.dates) {
      const list = days.get(date);
      if (!list?.length) continue;
      const code = at.get(`${personId}|${date}`);
      const t = code ? type.get(code) : undefined;
      for (const w of list) {
        if (w.altGroup) { const g = groups.get(w.altGroup) ?? { dates: [], w }; g.dates.push(date); groups.set(w.altGroup, g); continue; }
        const v = t ? wishViolation([w], t) : null;
        if (v) { out.push({ personId, date, type: w.type, hard: v.hard, code, message: v.message }); continue; }
        // A wanted shift (day or night) that was not given.
        if ((w.type === 'WD' || w.type === 'WN') && !(t && t.kind === 'shift' && t.isNight === (w.type === 'WN'))) {
          out.push({ personId, date, type: w.type, hard: false, code, message: `${WISH_LABELS[w.type]}, ${code ? `vpisano ${code}` : 'ni vpisano'}` });
        }
      }
    }
    for (const g of groups.values()) {
      const night = g.w.type === 'WN';
      const given = g.dates.filter((d) => { const t = type.get(at.get(`${personId}|${d}`) ?? ''); return t?.kind === 'shift' && t.isNight === night; });
      const want = Math.min(g.w.pick ?? 1, g.dates.length);
      if (given.length < want) out.push({ personId, date: g.dates[0], type: g.w.type, hard: false, message: `želi ${want} od ${g.dates.length} dni (${g.dates.map((d) => Number(d.slice(8))).join(', ')}.), dobil ${given.length}` });
      else if (g.w.noConsecutive && given.some((d, i) => i > 0 && Date.parse(d) - Date.parse(given[i - 1]) === 86400000)) {
        out.push({ personId, date: given[0], type: g.w.type, hard: false, message: 'želel je dni, ki niso zaporedni, dobil pa zaporedne' });
      }
    }
  }
  return out.sort((a, b) => Number(b.hard) - Number(a.hard) || a.date.localeCompare(b.date) || a.personId.localeCompare(b.personId));
}
