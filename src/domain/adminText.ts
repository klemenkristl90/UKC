// Free text for the schedule editor ("Napiši v urnik"): "Gregor Prosen dopust od 24.2. do konca meseca".
// Finds the person (tolerates typos, missing capitals and diacritics; asks when it is not unique), the code
// and the days. Deterministic rules, nothing leaves the browser. assumption: true (vocabulary is a first guess).
import type { Assignment, Holiday, ISODate, Person, ShiftType, YearMonth } from './types';
import { isWeekend } from './dates';
import { isHoliday } from './holidays';
import { leaveBlock } from './leaveDays';
import { fold, keywordHits, parseClauses, splitClauses, type KeywordDef, type SkippedLeaveDay } from './wishText';

/** What to write into the cell. `null` clears it. */
export type CellValue = string | null;

const WORDS: KeywordDef<CellValue>[] = [
  { re: /letni\s+dopust|dopust\w*|oddih\w*|pocitnic\w*|\bld\b/, type: 'LD' },
  { re: /izobrazevan\w*|seminar\w*|kongres\w*|tecaj\w*|\bsi\b/, type: 'SI' },
  { re: /bolniska\w*|bolniski\w*|bolan\b|bolna\b|\bbs\b/, type: 'BS' },
  { re: /koriscenj\w*\s+ur|koriscenj\w*|prosti\s+dan\w*|\bku\b/, type: 'KU' },
  { re: /nega\s+otrok\w*|\bnega\b|porodniska\w*/, type: 'NEGA' },
  { re: /studijsk\w*\s+dopust\w*|studijsk\w*/, type: 'ŠD' },
  { re: /vojsk\w*|\bsv\b/, type: 'SV' },
  { re: /izprazni|pocisti|odstrani|zbrisi|brisi|prosto/, type: null },
];

export interface Candidate { id: string; name: string }
export interface AdminEntry {
  /** Index of the clause in the text. */
  clause: number;
  source: string;
  /** Exactly one when the person is certain; several when the admin has to choose; none when nobody matched. */
  candidates: Candidate[];
  code: CellValue;
  dates: ISODate[];
  daysLabel: string;
  /** More than one day or a weekday rule: absence codes then land on working days (and days with a shift). */
  expanded: boolean;
  priority: 'must' | 'nice';
}
export interface AdminParse { entries: AdminEntry[]; unknown: string[]; otherMonth: string[]; skipped: SkippedLeaveDay[]; }

export function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** 2 exact, 1.6 typo (one or two letters off), 1.2 start of the name ("greg"), else 0. */
export function wordScore(word: string, name: string): number {
  if (!word || !name) return 0;
  if (word === name) return 2;
  if (word.length >= 3 && name.length > word.length && name.startsWith(word)) return 1.2;
  if (word.length >= 4 && name.length >= 4) {
    const d = levenshtein(word, name);
    if (d <= (Math.max(word.length, name.length) >= 7 ? 2 : 1)) return 1.6;
  }
  return 0;
}

const STOP = new Set(['do', 'od', 'in', 'ter', 'na', 'za', 'ob', 'v', 'naj', 'ima', 'dobi', 'vpisi', 'dodaj', 'konca', 'meseca', 'mesec', 'dan', 'dni', 'vse', 'vsi']);

interface Match { person: Person; score: number; spans: Array<[number, number]> }

/** Persons whose names fit the words of the clause best, and the words they used. */
export function findPersons(text: string, persons: Person[], masked: Array<[number, number]>): Match[] {
  const words: Array<{ w: string; start: number; end: number }> = [];
  for (const m of text.matchAll(/[a-z]+/g)) {
    const start = m.index!, end = start + m[0].length;
    if (m[0].length < 3 || STOP.has(m[0]) || masked.some(([a, b]) => start < b && end > a)) continue;
    words.push({ w: m[0], start, end });
  }
  const out: Match[] = [];
  for (const p of persons) {
    const first = fold(p.firstName).split(/[\s-]+/), last = fold(p.lastName).split(/[\s-]+/);
    let best: { score: number; spans: Array<[number, number]> } = { score: 0, spans: [] };
    // One word for the first name and one for the surname, different words.
    const options = (names: string[]) => words.map((x) => ({ x, s: Math.max(0, ...names.map((n) => wordScore(x.w, n))) })).filter((o) => o.s > 0);
    const f = options(first), l = options(last);
    for (const a of [null, ...f]) for (const b of [null, ...l]) {
      if (a && b && a.x === b.x) continue;
      const score = (a?.s ?? 0) + (b?.s ?? 0);
      if (score > best.score) best = { score, spans: [a, b].filter(Boolean).map((o) => [o!.x.start, o!.x.end] as [number, number]) };
    }
    if (best.score >= 1.2) out.push({ person: p, score: best.score, spans: best.spans });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function parseAdminText(input: string, month: YearMonth, persons: Person[], holidays: Holiday[] = [], types: ShiftType[] = []): AdminParse {
  const out: AdminParse = { entries: [], unknown: [], otherMonth: [], skipped: [] };
  // Shift codes of the unit (BD1, PA1D ...) are keywords too, longest first so that "BD1" does not read as "BD".
  const shiftDefs: KeywordDef<CellValue>[] = types.filter((t) => t.kind === 'shift').map((t) => t.code).sort((a, b) => b.length - a.length)
    .map((c) => ({ re: new RegExp(`(?<![a-z0-9])${fold(c).replace(/[^a-z0-9]/g, '')}(?![a-z0-9])`), type: c as CellValue }));
  const defs = [...shiftDefs, ...WORDS];
  splitClauses(input).forEach((clause, index) => {
    const text = fold(clause);
    const masked = keywordHits<CellValue>(text, defs).map((h) => [h.index, h.end] as [number, number]);
    const matches = findPersons(text, persons, masked);
    if (!matches.length) { out.unknown.push(clause); return; }
    const top = matches[0].score;
    const tied = matches.filter((m) => m.score >= top - 0.01);
    // A surname or a full name that fits clearly better than the rest decides; otherwise the admin chooses.
    const cands = tied.slice(0, 6).map((m) => ({ id: m.person.id, name: m.person.displayName }));
    // Hide the words that named the person, so that a surname like "Petek" is not read as a weekday.
    let rest = clause;
    for (const [a, b] of tied[0].spans) rest = rest.slice(0, a) + ' '.repeat(b - a) + rest.slice(b);
    const r = parseClauses<CellValue>([rest], month, holidays, defs, () => 'must', (t) => t === 'LD');
    out.otherMonth.push(...r.otherMonth);
    out.skipped.push(...r.skipped);
    if (!r.items.length && r.skipped.length) return;
    if (!r.items.length) { out.unknown.push(clause); return; }
    for (const it of r.items) {
      out.entries.push({ clause: index, source: clause, candidates: cands, code: it.type, dates: it.dates, daysLabel: it.daysLabel, expanded: it.expanded, priority: it.priority });
    }
  });
  return out;
}

export interface CellPlanEdit { personId: string; date: ISODate; value: CellValue }

/**
 * Cells to write for one entry. Absence codes over a range (or weekday rule) go on working days and on days where
 * the person already has an entry; weekends and holidays stay as they are. An explicitly named day is always written.
 */
export function entryEdits(entry: AdminEntry, personId: string, existing: Assignment[], types: ShiftType[], holidays: Holiday[]): CellPlanEdit[] {
  const kind = types.find((t) => t.code === entry.code)?.kind;
  const have = new Set(existing.filter((a) => a.personId === personId).map((a) => a.date));
  const absence = kind === 'absence' && entry.expanded;
  return entry.dates
    .filter((d) => entry.code !== 'LD' || !leaveBlock(d, holidays))
    .filter((d) => !absence || (!isWeekend(d) && !isHoliday(d, holidays)) || have.has(d))
    .map((date) => ({ personId, date, value: entry.code }));
}
