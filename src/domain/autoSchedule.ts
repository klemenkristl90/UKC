// Rule-based proposal for the people-grid boards (EzB): fills EMPTY cells to meet the coverage rules, keeping what is
// already entered, and respects wishes ("cannot", leave, sick leave, external duties), rest after a night, a cap of
// consecutive shifts and each person's share of the monthly obligation. Deterministic; no AI service involved.
import type { CoverageRule, Holiday, ISODate, Person, ShiftType } from './types';
import { ruleFor } from './coverage';
import { addDays } from './dates';
import { obligationHours } from './hours';
import { extBlocks, type DayWish } from './scheduleWishes';
import { shiftTypeMap } from './shiftTypes';

export interface ProposalInput {
  month: string;
  dates: ISODate[];
  /** People who may be placed (rostered, units fit the board, no guests). */
  people: Person[];
  /** Entries that already exist (kept as they are): personId, date, code. */
  existing: { personId: string; date: ISODate; code: string }[];
  /** Wishes per person and day (see wishesForPerson). */
  wishes: Map<string, Map<ISODate, DayWish[]>>;
  types: ShiftType[];
  rules: CoverageRule[];
  holidays: Holiday[];
  /** Coverage groups to fill, in this order (nights first is wiser: they are the hardest). */
  groups: string[];
  unit: string;
  maxConsecutive?: number;
  /** Entries of the days just before the month (published schedule of the previous month): they count for rest after a night and for the run of consecutive shifts, but not for the targets. */
  before?: { personId: string; date: ISODate; code: string }[];
  /** Number of entries to aim for per person, where it should differ from the share of the monthly obligation. */
  targets?: Map<string, number>;
  /** After the minimum coverage: extra shifts in these groups for people still below their target (balance towards 0),
   *  at most `extraPerDay` above the minimum of a day, and only for the listed people when `only` is given. */
  topUp?: { groups: string[]; extraPerDay: number; only?: Set<string> };
}
export interface Proposal {
  edits: { rowId: string; colId: ISODate; value: string }[];
  /** Days and groups where the rule could not be met, with the level of the rule and why nobody was left. */
  gaps: { date: ISODate; group: string; missing: number; level: 'required' | 'recommended'; why: string }[];
  /** How many entries each person gets (existing + proposed) against the target. */
  load: { personId: string; entries: number; target: number }[];
}

const AWAY = new Set(['X', 'LD', 'SI', 'BS', 'KU', 'EXT', 'F']);
const entryHours = 12;

/** A proposal never fills days that are already over: in the current month only today and later. */
export function proposalDates(dates: ISODate[], today: ISODate): ISODate[] {
  return dates.filter((d) => d >= today);
}

export function proposeSchedule(inp: ProposalInput): Proposal {
  const map = shiftTypeMap(inp.types);
  const maxRun = inp.maxConsecutive ?? 4;
  const taken = new Map<string, string>(); // `${pid}|${date}` -> code
  for (const e of inp.before ?? []) taken.set(`${e.personId}|${e.date}`, e.code);
  for (const e of inp.existing) taken.set(`${e.personId}|${e.date}`, e.code);
  const entries = new Map<string, number>();
  for (const e of inp.existing) entries.set(e.personId, (entries.get(e.personId) ?? 0) + 1);
  const nights = new Map<string, number>();
  for (const e of inp.existing) if (map.get(e.code)?.isNight) nights.set(e.personId, (nights.get(e.personId) ?? 0) + 1);
  const target = new Map(inp.people.map((p) => [p.id, inp.targets?.get(p.id) ?? Math.max(0, Math.round(obligationHours(inp.month, p.employmentPct, inp.holidays) / entryHours))]));

  const wishAt = (pid: string, date: ISODate) => inp.wishes.get(pid)?.get(date) ?? [];
  // "2 of these days" (alternatives): once a person has the days they asked for, the other days lose their pull.
  const altPlaced = new Map<string, number>();
  const noteAlt = (pid: string, date: ISODate, night: boolean) => {
    for (const w of wishAt(pid, date)) {
      if (w.altGroup && ((w.type === 'WN') === night)) altPlaced.set(`${pid}|${w.altGroup}`, (altPlaced.get(`${pid}|${w.altGroup}`) ?? 0) + 1);
    }
  };
  const altFull = (pid: string, w: DayWish) => !!w.altGroup && (altPlaced.get(`${pid}|${w.altGroup}`) ?? 0) >= (w.pick ?? 1);
  /** The day is taken for this kind of shift: leave and the like for the whole day, work elsewhere only for the hours it covers. */
  const blocksNow = (w: DayWish, night: boolean) => (w.type === 'EXT' ? extBlocks(w, night) : AWAY.has(w.type));
  const isNightCode = (code: string | undefined) => !!code && !!map.get(code)?.isNight;
  const codesOf = (group: string) => inp.types.filter((t) => t.group === group && t.kind === 'shift' && (!t.unit || t.unit === inp.unit)).map((t) => t.code).sort();

  const run = (pid: string, date: ISODate): number => {
    let n = 0;
    const works = (d: ISODate) => map.get(taken.get(`${pid}|${d}`) ?? '')?.kind === 'shift';
    for (let d = addDays(date, -1); works(d) && n < 10; d = addDays(d, -1)) n++;
    // Days after count too: places are filled in passes, so a later day may already be taken.
    for (let d = addDays(date, 1); works(d) && n < 10; d = addDays(d, 1)) n++;
    return n;
  };
  const allowed = (p: Person, date: ISODate, night: boolean): boolean => {
    if (taken.has(`${p.id}|${date}`)) return false;
    for (const w of wishAt(p.id, date)) {
      if (w.priority !== 'must' && !AWAY.has(w.type)) continue;
      if (w.priority === 'must' && blocksNow(w, night)) return false;
      // Alternatives that must not follow each other: no shift next to a day of the same group that is already taken.
      if (w.noConsecutive && w.altGroup) {
        for (const d of [addDays(date, -1), addDays(date, 1)]) {
          if (wishAt(p.id, d).some((o) => o.altGroup === w.altGroup) && map.get(taken.get(`${p.id}|${d}`) ?? '')?.kind === 'shift') return false;
        }
      }
      if (w.type === 'XD' && !night) return false;
      if (w.type === 'XN' && night) return false;
    }
    // After a night only a night (or nothing) the next day.
    const prev = taken.get(`${p.id}|${addDays(date, -1)}`);
    if (!night && isNightCode(prev)) return false;
    // Before a night shift the next day may not be a day shift already entered.
    const next = taken.get(`${p.id}|${addDays(date, 1)}`);
    if (night && next && map.get(next)?.kind === 'shift' && !isNightCode(next)) return false;
    return run(p.id, date) < maxRun;
  };
  const score = (p: Person, date: ISODate, night: boolean): number => {
    const t = target.get(p.id) ?? 0, e = entries.get(p.id) ?? 0;
    // Who has the smallest share of their own target goes first. Counting the share (not the number of missing shifts)
    // keeps people on 60 or 80 % in step with full-timers; with absolute numbers they only got a turn at the very end.
    let s = t > 0 ? ((t - e) / t) * 150 : -1000;
    for (const w of wishAt(p.id, date)) {
      if ((w.type === 'WN' && night) || (w.type === 'WD' && !night)) s += altFull(p.id, w) ? 0 : 15;
      if ((w.type === 'WN' && !night) || (w.type === 'WD' && night)) s -= 8;
      if (w.priority === 'nice' && (blocksNow(w, night) || w.type === 'XD' && !night || w.type === 'XN' && night)) s -= 25;
    }
    if (night) s -= (nights.get(p.id) ?? 0) * 3; // spread the nights
    const prev = taken.get(`${p.id}|${addDays(date, -1)}`);
    if (prev && map.get(prev)?.kind === 'shift') s -= 4; // prefer a free day in between
    s += (p.independent ? 2 : 0);
    return s;
  };

  const edits: Proposal['edits'] = [];
  const gaps: Proposal['gaps'] = [];
  const groups = [...inp.groups].sort((a, b) => Number(isGroupNight(b, inp.types)) - Number(isGroupNight(a, inp.types)));
  /** Why nobody could take the place: counted over the people who are still free that day. */
  const whyNot = (date: ISODate, night: boolean): string => {
    let busy = 0, wish = 0, rest = 0;
    for (const p of inp.people) {
      if (taken.has(`${p.id}|${date}`)) { busy++; continue; }
      const blocked = wishAt(p.id, date).some((w) => w.priority === 'must' && (blocksNow(w, night) || (w.type === 'XD' && !night) || (w.type === 'XN' && night)));
      if (blocked) wish++; else rest++;
    }
    return [busy ? `${busy} že vpisanih ali odsotnih` : '', wish ? `${wish} z obvezno željo` : '', rest ? `${rest} zaradi počitka ali izmen zapored` : ''].filter(Boolean).join(', ');
  };
  // Required rules first, over the whole month: a recommended place never takes a person a required place needs later.
  for (const level of ['required', 'recommended'] as const) {
    for (const date of inp.dates) {
      for (const group of groups) {
        const rule = ruleFor(inp.rules, group, date, inp.holidays);
        if (!rule || (rule.level ?? 'required') !== level) continue;
        const codes = codesOf(group);
        if (!codes.length) continue;
        const have = [...taken.entries()].filter(([k, c]) => k.endsWith(`|${date}`) && map.get(c)?.group === group).length;
        const night = isGroupNight(group, inp.types);
        let need = rule.min - have;
        const used = new Set([...taken.entries()].filter(([k]) => k.endsWith(`|${date}`)).map(([, c]) => c));
        while (need > 0) {
          const pool = inp.people.filter((p) => allowed(p, date, night)).sort((a, b) => score(b, date, night) - score(a, date, night) || a.id.localeCompare(b.id));
          const pick = pool[0];
          const code = codes.find((c) => !used.has(c)) ?? codes[0];
          if (!pick) break;
          taken.set(`${pick.id}|${date}`, code);
          noteAlt(pick.id, date, night);
          used.add(code);
          entries.set(pick.id, (entries.get(pick.id) ?? 0) + 1);
          if (night) nights.set(pick.id, (nights.get(pick.id) ?? 0) + 1);
          edits.push({ rowId: pick.id, colId: date, value: code });
          need--;
        }
        if (need > 0) gaps.push({ date, group, missing: need, level, why: whyNot(date, night) });
      }
    }
  }
  if (inp.topUp) {
    const count = (date: ISODate, group: string) => [...taken.entries()].filter(([k, c]) => k.endsWith(`|${date}`) && map.get(c)?.group === group).length;
    for (const group of inp.topUp.groups) {
      const night = isGroupNight(group, inp.types);
      const codes = codesOf(group);
      if (!codes.length) continue;
      const missing = (p: Person) => (target.get(p.id) ?? 0) - (entries.get(p.id) ?? 0);
      const pool = inp.people.filter((p) => !inp.topUp!.only || inp.topUp!.only.has(p.id));
      // One shift at a time to whoever is furthest below the target, on the day that has the fewest people so far.
      for (let guard = 0; guard < 2000; guard++) {
        const next = pool.filter((p) => missing(p) >= 1).sort((a, b) => missing(b) / (target.get(b.id) || 1) - missing(a) / (target.get(a.id) || 1) || a.id.localeCompare(b.id));
        let placed = false;
        for (const p of next) {
          const day = inp.dates
            .filter((d) => { const rule = ruleFor(inp.rules, group, d, inp.holidays); return !!rule && count(d, group) < (rule.max ?? rule.min + inp.topUp!.extraPerDay) && count(d, group) < rule.min + inp.topUp!.extraPerDay && allowed(p, d, night); })
            .sort((a, b) => count(a, group) - count(b, group) || score(p, b, night) - score(p, a, night) || a.localeCompare(b))[0];
          if (!day) continue;
          const used = new Set([...taken.entries()].filter(([k]) => k.endsWith(`|${day}`)).map(([, c]) => c));
          const code = codes.find((c) => !used.has(c)) ?? codes[0];
          taken.set(`${p.id}|${day}`, code);
          noteAlt(p.id, day, night);
          entries.set(p.id, (entries.get(p.id) ?? 0) + 1);
          if (night) nights.set(p.id, (nights.get(p.id) ?? 0) + 1);
          edits.push({ rowId: p.id, colId: day, value: code });
          placed = true;
          break;
        }
        if (!placed) break;
      }
    }
  }
  return { edits, gaps, load: inp.people.map((p) => ({ personId: p.id, entries: entries.get(p.id) ?? 0, target: target.get(p.id) ?? 0 })) };
}

function isGroupNight(group: string, types: ShiftType[]): boolean {
  return types.some((t) => t.group === group && t.isNight);
}
