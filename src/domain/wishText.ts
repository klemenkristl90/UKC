// Free-text wishes ("AI vnos"): turns a sentence like "dopust od 10. do 14., ob sobotah ne morem" into concrete
// wish items for one month. Deterministic rules, no external service: the text never leaves the browser.
// assumption: true. The vocabulary is a first guess and is meant to grow from real examples.
import { splitLeaveDays, type LeaveBlock } from './leaveDays';
import type { Holiday, ISODate, Wish, WishType, YearMonth } from './types';
import { formatDate, monthDates, weekday } from './dates';
import { wishInfo } from './wishes';

export interface ParsedWishItem {
  /** Days the wish applies to (already limited to the month, ascending). */
  dates: ISODate[];
  type: WishType;
  priority: Wish['priority'];
  /** The piece of the original text this came from. */
  source: string;
  /** Short human description of the days, e.g. "10.–14." or "vse sobote". */
  daysLabel: string;
}

export interface ParsedWishText {
  items: ParsedWishItem[];
  /** Parts of the text that could not be turned into a wish. */
  unknown: string[];
  /** Days mentioned for another month (not entered). */
  otherMonth: string[];
  /** Leave days left out (weekend, holiday): shown in the preview with the reason. */
  skipped: SkippedLeaveDay[];
}

/** Lower case, no diacritics, so "ČETRTEK" and "cetrtek" read the same. */
export function fold(s: string): string {
  return s.toLowerCase().replace(/č/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/ć/g, 'c').replace(/đ/g, 'dj');
}

// Order matters: the more specific phrases first. The text is folded (no diacritics) before matching.
const KEYWORDS: KeywordDef<WishType>[] = [
  { re: /(ne\s+(zelim|bi\s+hotel\w*|bi\s+rad\w*|morem|utegnem|bom)\s+(delat\w*\s+)?(nocn\w*|nocem|noc\w*|ponoci))|brez\s+noc\w*|ne\s+delam\s+ponoci/, type: 'XN' },
  { re: /(ne\s+(zelim|morem|utegnem|bom)\s+(delat\w*\s+)?(dnevn\w*|podnevi|dan\b))|brez\s+dnevn\w*/, type: 'XD' },
  { re: /(zelim|rad\s+bi|rada\s+bi|bi\s+hotel\w*|prosim)\s+(delat\w*\s+)?(nocn\w*|noc\b|nocem)/, type: 'WN' },
  { re: /(zelim|rad\s+bi|rada\s+bi|bi\s+hotel\w*|prosim)\s+(delat\w*\s+)?(dnevn\w*|dan\b|podnevi)/, type: 'WD' },
  { re: /ne\s+morem|ne\s+utegnem|ne\s+bom\s+(na\s+voljo|delal\w*|prisotn\w*)|nisem\s+na\s+voljo|ne\s+delam|ne\s+moremo|zasedeno|zasedena|zaseden|nedosegljiv\w*/, type: 'X' },
  { re: /dopust\w*|letni\s+dopust|oddih\w*|pocitnic\w*/, type: 'LD' },
  { re: /izobrazevan\w*|seminar\w*|kongres\w*|tecaj\w*/, type: 'SI' },
  { re: /bolniska\w*|bolniski\w*|bolan\b|bolna\b/, type: 'BS' },
  { re: /mentorsk\w*|mentor\w*/, type: 'MENTOR' },
  { re: /prosto|prost\s+dan|prostih?\b|zelim\s+prost\w*|free/, type: 'F' },
  { re: /zelim\s+(delat\w*\s+)?nocn\w*|zelim\s+noc\w*/, type: 'WN' },
  { re: /zelim\s+(delat\w*\s+)?(dnevn\w*|dan)\b/, type: 'WD' },
];

export const NICE = /(ce\s+se\s+da|po\s+moznosti|raje|ni\s+nujno|ce\s+gre|ce\s+je\s+mogoce|zazeleno)/;
export const MUST = /(nujno|obvezno|res\s+ne|nikakor|absolutno)/;

const MONTH_STEMS = ['januar', 'februar', 'marc', 'april', 'maj', 'junij', 'julij', 'avgust', 'september', 'oktober', 'november', 'december'];
const WEEKDAY_STEMS: Array<[RegExp, number]> = [
  [/ponedeljk\w*/, 0], [/torek|torkih|torka|torku|torke\b/, 1], [/sred[aeiou]\b|sredah|sredo/, 2],
  [/cetrt\w*/, 3], [/petek|petk\w*/, 4], [/sobot\w*/, 5], [/nedelj\w*/, 6],
];

const WD_WORD = 'ponedeljk\\w*|torek|torkih|torka|torku|sred[aeiou]\\b|sredah|sredo|cetrt\\w*|petek|petk\\w*|sobot\\w*|nedelj\\w*';
const AMBIGUOUS = new RegExp(`\\brazen\\b|\\b(prv\\w+|drug\\w+|tretj\\w+|cetrt\\w+|zadnj\\w+)\\s+(${WD_WORD})|(${WD_WORD})\\s*(do|-|–)\\s*(${WD_WORD})|\\d\\s*/\\s*\\d`);

interface Hit<T = WishType> { index: number; end: number; type: T; }

export interface KeywordDef<T> { re: RegExp; type: T; }

export function keywordHits<T = WishType>(text: string, defs: KeywordDef<T>[] = KEYWORDS as unknown as KeywordDef<T>[]): Hit<T>[] {
  const hits: Hit<T>[] = [];
  for (const k of defs) {
    const re = new RegExp(k.re.source, 'g');
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const index = m.index, end = index + m[0].length;
      // A more specific phrase already covers this place.
      if (hits.some((h) => index < h.end && end > h.index)) continue;
      hits.push({ index, end, type: k.type });
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

interface DateRef { from: number; to: number; start: number; end: number; month?: number; }

/** Day numbers (with optional month) and ranges in a piece of folded text. */
export function dateRefs(text: string): { refs: DateRef[]; used: Array<[number, number]> } {
  const tokenRe = /(?<![\d:])(\d{1,2})(?![\d:])(?:\s*\.\s*(\d{1,2})\s*\.(?!\d)|\s*\.?\s*(januar\w*|februar\w*|marc\w*|april\w*|maj\w*|junij\w*|julij\w*|avgust\w*|september\w*|oktober\w*|november\w*|december\w*)|(\.)(?!\d))?/g;
  interface Tok { day: number; month?: number; start: number; end: number; hasDot: boolean; }
  const toks: Tok[] = [];
  for (let m = tokenRe.exec(text); m; m = tokenRe.exec(text)) {
    const day = Number(m[1]);
    let month: number | undefined;
    let end = m.index + m[0].length;
    const hasDot = m[4] !== undefined || m[3] !== undefined || m[2] !== undefined;
    if (m[2] !== undefined) {
      month = Number(m[2]);
      // "10. 14." is two days, not a date with month 14.
      if (month < 1 || month > 12 || month === day + 1) { month = undefined; end = m.index + m[1].length + 1; tokenRe.lastIndex = end; }
    }
    if (m[3]) month = MONTH_STEMS.findIndex((s) => m[3].startsWith(s.slice(0, 3))) + 1 || undefined;
    if (day < 1 || day > 31) continue;
    toks.push({ day, month, start: m.index, end, hasDot });
  }
  const refs: DateRef[] = [];
  const used: Array<[number, number]> = [];
  // "5, 6 in 7": plain numbers joined by a comma or "in" are days when they form a list.
  const joined = (i: number) => i >= 0 && i + 1 < toks.length && /^\s*(,|in)\s*$/.test(text.slice(toks[i].end, toks[i + 1].start));
  const listed = (i: number) => joined(i) || joined(i - 1);
  for (let i = 0; i < toks.length; i++) {
    const a = toks[i];
    const b = toks[i + 1];
    const between = b ? text.slice(a.end, b.start) : '';
    if (b && /^\s*(-|–|do)\s*$/.test(between)) {
      refs.push({ from: a.day, to: b.day, start: a.start, end: b.end, month: b.month ?? a.month });
      used.push([a.start, b.end]);
      i++;
    } else if (a.hasDot || listed(i)) {
      refs.push({ from: a.day, to: a.day, start: a.start, end: a.end, month: a.month });
      used.push([a.start, a.end]);
    }
  }
  return { refs, used };
}

export function weekdaysIn(text: string): { days: number[]; label: string; spans: Array<[number, number]> } {
  const days = new Set<number>();
  const spans: Array<[number, number]> = [];
  const labels: string[] = [];
  const we = /vikend\w*|konec\s+tedn\w*/g;
  for (let m = we.exec(text); m; m = we.exec(text)) { days.add(5); days.add(6); spans.push([m.index, m.index + m[0].length]); labels.push('vikendi'); }
  for (const [re, n] of WEEKDAY_STEMS) {
    const r = new RegExp(re.source, 'g');
    for (let m = r.exec(text); m; m = r.exec(text)) {
      if (n === 6 && /^nedelj\w*\s+(mesec|v\s)/.test(text.slice(m.index))) continue;
      days.add(n); spans.push([m.index, m.index + m[0].length]);
    }
  }
  const names = ['ponedeljki', 'torki', 'srede', 'četrtki', 'petki', 'sobote', 'nedelje'];
  if (!labels.length) for (const n of [...days].sort()) labels.push(names[n]);
  return { days: [...days].sort(), label: labels.length ? `vse ${labels.join(', ')}` : '', spans };
}

const dayLabel = (n: number) => `${n}.`;

export interface ClauseItem<T> {
  dates: ISODate[];
  type: T;
  priority: 'must' | 'nice';
  /** The clause this came from (original spelling). */
  source: string;
  index: number;
  daysLabel: string;
  /** More than one day, or a weekday rule: not a single explicit date. */
  expanded: boolean;
}
export interface SkippedLeaveDay { date: ISODate; reason: LeaveBlock; source: string }
export interface ClauseResult<T> { items: ClauseItem<T>[]; unknown: string[]; otherMonth: string[]; skipped: SkippedLeaveDay[]; }

/** Split free text into clauses: new line, ";" or a sentence end (a period before a capital letter). */
export function splitClauses(input: string): string[] {
  return input.split(/\n+|;|[!?]+|(?<!\d)\.(?=\s+[A-ZČŠŽ])/).map((c) => c.trim()).filter(Boolean);
}

/** Generic reader: keywords (what), dates / weekdays (when). `clauses` may be given already pre-processed. */
export function parseClauses<T>(
  clauses: string[], month: YearMonth, holidays: Holiday[], defs: KeywordDef<T>[],
  defaultPriority: (t: T) => 'must' | 'nice', skipHolidays: (t: T) => boolean,
): ClauseResult<T> {
  const result: ClauseResult<T> = { items: [], unknown: [], otherMonth: [], skipped: [] };
  const monthNo = Number(month.slice(5, 7));
  const all = monthDates(month);
  const addUnknown = (u: string) => { if (!result.unknown.includes(u)) result.unknown.push(u); };
  clauses.forEach((clause, index) => {
    const text = fold(clause).replace(/do\s+konca\s+mesec\w*/g, 'do 31.');
    const hits = keywordHits<T>(text, defs);
    if (!hits.length) { result.unknown.push(clause); return; }
    // Phrases that are easy to misread (exceptions, ordinals, weekday ranges, "15/1"): never guess.
    if (AMBIGUOUS.test(text)) { result.unknown.push(`${clause} (nejasno, vpiši ročno)`); return; }
    const { refs } = dateRefs(text);
    const wd = weekdaysIn(text);
    const refTaken = new Set<DateRef>();
    const wdTaken = new Set<number>();
    hits.forEach((h, i) => {
      const prevEnd = i === 0 ? 0 : hits[i - 1].end;
      const nextStart = i + 1 < hits.length ? hits[i + 1].index : text.length;
      const pick = (lo: number, hi: number) => ({
        r: refs.filter((r) => r.start >= lo && r.end <= hi && !refTaken.has(r)),
        w: wd.spans.map((sp, si) => ({ sp, si })).filter(({ sp, si }) => sp[0] >= lo && sp[1] <= hi && !wdTaken.has(si)),
      });
      let { r, w } = pick(h.end, nextStart);
      if (!r.length && !w.length) ({ r, w } = pick(prevEnd, h.index));
      r.forEach((x) => refTaken.add(x));
      w.forEach(({ si }) => wdTaken.add(si));
      const scope = text.slice(prevEnd, nextStart);
      const priority = NICE.test(scope) ? 'nice' : MUST.test(scope) ? 'must' : defaultPriority(h.type);
      const dates = new Set<ISODate>();
      const labels: string[] = [];
      for (const x of r) {
        if (x.month !== undefined && x.month !== monthNo) {
          result.otherMonth.push(text.slice(x.start, x.end).trim() || `${x.from}.`);
          continue;
        }
        // A reversed range ("30. do 2.") spans two months: do not guess.
        if (x.from > x.to) { addUnknown(`${text.slice(x.start, x.end).trim()} (obrnjen razpon, vpiši ročno)`); continue; }
        const lo = x.from, hi = x.to;
        if (lo > all.length) { addUnknown(`${lo}. (ni v tem mesecu)`); continue; }
        // A range that runs past the end of the month ends with the month ("do konca meseca").
        all.filter((d) => Number(d.slice(8)) >= lo && Number(d.slice(8)) <= hi).forEach((d) => dates.add(d));
        labels.push(lo === hi ? dayLabel(lo) : hi >= all.length ? `${lo}. do konca meseca` : `${lo}.–${hi}.`);
      }
      let expanded = r.some((x) => x.from !== x.to);
      if (w.length) {
        expanded = true;
        const set = new Set(w.map(({ si }) => {
          const part = text.slice(wd.spans[si][0], wd.spans[si][1]);
          return /vikend|konec/.test(part) ? [5, 6] : WEEKDAY_STEMS.filter(([re]) => re.test(part)).map(([, n]) => n);
        }).flat());
        // "ob sobotah 5. in 12." means only those listed dates, so a weekday filter only adds days when no date is given.
        if (!r.length) {
          all.filter((d) => set.has(weekday(d))).forEach((d) => dates.add(d));
          labels.push(wd.label || 'izbrani dnevi v tednu');
        } else {
          for (const d of [...dates]) if (!set.has(weekday(d))) dates.delete(d);
          if (!dates.size) { addUnknown(`${clause} (dan v tednu se ne ujema z datumom)`); return; }
        }
      }
      if (!dates.size) { if (!r.length) addUnknown(clause); return; }
      let list = [...dates].sort();
      // Leave never lands on a Saturday, Sunday or holiday (decision 24. 12. 2026): those days are skipped and reported.
      if (skipHolidays(h.type)) {
        const split = splitLeaveDays(list, holidays);
        split.skipped.forEach((s) => result.skipped.push({ ...s, source: clause }));
        list = split.allowed;
        if (!list.length) return;
      }
      result.items.push({ dates: list, type: h.type, priority, source: clause, index, daysLabel: labels.join(', ') || `${list.length} dni`, expanded });
    });
  });
  return result;
}

/** Parse the whole text for a month. Never throws; what is not understood goes to `unknown`. */
export function parseWishText(input: string, month: YearMonth, holidays: Holiday[] = []): ParsedWishText {
  const r = parseClauses<WishType>(splitClauses(input), month, holidays, KEYWORDS, (t) => wishInfo(t).defaultPriority, (t) => t === 'LD');
  return { items: r.items.map(({ dates, type, priority, source, daysLabel }) => ({ dates, type, priority, source, daysLabel })), unknown: r.unknown, otherMonth: r.otherMonth, skipped: r.skipped };
}

/** Merge items so that a day appears only once; later items win (the text is read from left to right). */
export function planWishItems(items: ParsedWishItem[]): ParsedWishItem[] {
  const last = new Map<ISODate, number>();
  items.forEach((it, i) => it.dates.forEach((d) => last.set(d, i)));
  return items
    .map((it, i) => ({ ...it, dates: it.dates.filter((d) => last.get(d) === i) }))
    .filter((it) => it.dates.length);
}

/** Plain Slovenian line for the preview: which leave days were skipped and why. */
export function skippedLeaveText(skipped: SkippedLeaveDay[]): string {
  const day = (d: ISODate) => formatDate(d).replace(/\s?\d{4}$/, '');
  const of = (r: LeaveBlock) => skipped.filter((s) => s.reason === r).map((s) => day(s.date));
  const parts = [];
  if (of('weekend').length) parts.push(`${of('weekend').join(', ')} (sobota ali nedelja)`);
  if (of('holiday').length) parts.push(`${of('holiday').join(', ')} (praznik)`);
  return parts.length ? `Dopust ni vpisan za: ${parts.join('; ')}. Dopusta ni mogoče vpisati na soboto, nedeljo ali praznik.` : '';
}
