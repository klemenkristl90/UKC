// Free-text wishes ("AI vnos"): turns a sentence like "dopust od 10. do 14., ob sobotah ne morem" into concrete
// wish items for one month. Deterministic rules, no external service: the text never leaves the browser.
// assumption: true. The vocabulary is a first guess and is meant to grow from real examples.
import { splitLeaveDays, type LeaveBlock } from './leaveDays';
import type { Holiday, ISODate, Wish, WishType, YearMonth } from './types';
import { addMonths, formatDate, monthDates, weekday } from './dates';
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
  /** For EXT (work elsewhere): what the person wrote, e.g. "FZV", and "do 13.00" as 'HH:MM'. */
  label?: string;
  to?: string;
  /** "2x izmed 10, 13, 14": the days are alternatives and this many of them are wanted. */
  pick?: number;
  /** The alternatives must not follow each other ("nista zapored"). */
  noConsecutive?: boolean;
  /** "Kot vedno brez nočne ob četrtkih": the weekdays (0 = Monday) the wish could be saved for as a standing wish. */
  standingWeekdays?: number[];
}

export interface ParsedWishText {
  items: ParsedWishItem[];
  /** Parts of the text that could not be turned into a wish. */
  unknown: string[];
  /** Days mentioned for another month (not entered). */
  otherMonth: string[];
  /** Leave days left out (weekend, holiday): shown in the preview with the reason. */
  skipped: SkippedLeaveDay[];
  /** "piši me 15x", "vsaj 12 izmen": wish for the number of shifts in the month. */
  wantedShifts?: { min?: number; max?: number; source: string };
  /** Wishes that name another month explicitly (offered as "vpiši še v marec"). */
  otherMonthItems?: { month: YearMonth; items: ParsedWishItem[] }[];
}

/** Lower case, no diacritics, so "ČETRTEK" and "cetrtek" read the same. */
export function fold(s: string): string {
  return s.toLowerCase().replace(/č/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/ć/g, 'c').replace(/đ/g, 'dj');
}

/** Edit distance with swapped neighbours counted as one change ("denvno" -> "dnevno"). */
export function levenshtein(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Words people misspell most; one wrong or swapped letter is repaired ("denvno", "dopusst"). Folded, no diacritics.
const TYPO_VOCAB = ['dopust', 'dopusta', 'dopustu', 'dnevno', 'dnevna', 'dnevni', 'dnevne', 'nocno', 'nocna', 'nocni', 'nocne', 'nocnih',
  'prosto', 'bolniska', 'bolniski', 'zasedena', 'zaseden', 'zasedeno', 'koriscenje', 'vikend', 'vikendi', 'izobrazevanje', 'ponedeljek', 'torek', 'cetrtek', 'petek', 'sobota', 'nedelja'];
export function fixTypos(text: string): string {
  return text.replace(/[a-z]{6,}/g, (w) => {
    if (TYPO_VOCAB.includes(w)) return w;
    const near = TYPO_VOCAB.filter((v) => v[0] === w[0] && Math.abs(v.length - w.length) <= 1 && levenshtein(v, w) === 1);
    return near.length === 1 ? near[0] : w;
  });
}

const NEG = '(?:\\bne\\b|\\bnebi\\b|\\bnikoli\\b|\\bbrez\\b|\\bnisem\\b)';
// Order matters: the more specific phrases first. The text is folded (no diacritics) before matching.
const KEYWORDS: KeywordDef<WishType>[] = [
  // "ne morem nočne", "ne piše nočno", "brez noči", "nočnih se ne delam": a negation, at most three words, then the shift.
  { re: new RegExp(`${NEG}(?:\\s+[a-z]+){0,3}?\\s+(?:nocn\\w*|noc\\w*|ponoci)|nocn\\w*\\s+(?:se\\s+)?ne\\s+(?:delam|morem|zelim)`), type: 'XN' },
  { re: new RegExp(`${NEG}(?:\\s+[a-z]+){0,3}?\\s+(?:dnevn\\w*|denvn\\w*|podnevi)|dnevn\\w*\\s+(?:se\\s+)?ne\\s+(?:delam|morem|zelim)`), type: 'XD' },
  { re: /(zelim|rad\s+bi|rada\s+bi|bi\s+hotel\w*|prosim)\s+(delat\w*\s+)?(nocn\w*|noc\b|nocem)/, type: 'WN' },
  { re: /(zelim|rad\s+bi|rada\s+bi|bi\s+hotel\w*|prosim)\s+(delat\w*\s+)?(dnevn\w*|dan\b|podnevi)/, type: 'WD' },
  { re: /ne\s+morem|ne\s+utegnem|ne\s+bom\s+(na\s+voljo|delal\w*|prisotn\w*)|nisem\s+na\s+voljo|ne\s+delam|ne\s+moremo|zasedeno|zasedena|zaseden|zasedeni|nedosegljiv\w*|ne\s+bo\s+me|me\s+ne\s+bo|ne\s+ustrezaj\w*|najmanj\s+(?:mi\s+)?ustrezaj\w*|nikakor\s+ne/, type: 'X' },
  { re: /\bdopust\w*|letni\s+dopust|\brld\b|\bld\b|oddih\w*|pocitnic\w*/, type: 'LD' },
  // "SI" counts as education only where it stands like a code: at the start, after a date, before ":" or "(".
  { re: /izobrazevan\w*|seminar\w*|kongres\w*|konferenc\w*|tecaj\w*|(?<=\d\.?\s{0,2})\bsi\b(?!\s+\d)|^\s*\bsi\b|\bsi\b(?=\s*[:(])/, type: 'SI' },
  { re: /bolniska\w*|bolniski\w*|bolan\b|bolna\b|\bbs\b/, type: 'BS' },
  { re: /koriscenj\w*(?:\s+ur)?|\bku\b/, type: 'KU' },
  { re: /mentorsk\w*|mentor\w*/, type: 'MENTOR' },
  // Work elsewhere (assumption: true; the list of places comes from three years of real e-mails and is meant to grow).
  { re: /\b(?:mf|fzv|ehp|hnmp|phe)\b|delam\s+(?:v|na|pri)\s+[a-z]+/, type: 'EXT' },
  { re: /\bfraj\w*|\bfrej\w*|\bfray\w*|\bfre[ei]\b|\bprost(?:o|a|i|e|ih|ega)?\b|zelim\s+prost\w*/, type: 'F' },
  { re: /zelim\s+(delat\w*\s+)?nocn\w*|zelim\s+noc\w*/, type: 'WN' },
  { re: /zelim\s+(delat\w*\s+)?(dnevn\w*|dan)\b/, type: 'WD' },
  // A shift word without "želim": "5.12. EzB nočni", "Dnevni: 3., 10.". Last, so that every negation and code wins.
  { re: /\b(?:nocn\w*|noc)\b/, type: 'WN' },
  { re: /\b(?:dnevn\w*|denvn\w*)\b|\bez[bp]\s+dan\b/, type: 'WD' },
];

export const NICE = /(ce\s+se\s+da|po\s+moznosti|raje|ni\s+nujno|ce\s+gre|ce\s+je\s+mogoce|zazeleno)/;
export const MUST = /(nujno|obvezno|res\s+ne|nikakor|absolutno)/;

const MONTH_STEMS = ['januar', 'februar', 'marc', 'april', 'maj', 'junij', 'julij', 'avgust', 'september', 'oktober', 'november', 'december'];
const MON = '(?:jan|feb|mar|apr|maj|jun|jul|avg|sep|okt|nov|dec)[a-z]{0,6}';
const monthNumber = (word: string) => MONTH_STEMS.findIndex((s) => word.startsWith(s.slice(0, 3))) + 1 || undefined;
const WEEKDAY_STEMS: Array<[RegExp, number]> = [
  [/ponedeljek|ponedeljk\w*/, 0], [/torek|torkih|torka|torku|torke\b|torki\b/, 1], [/sred[aeiou]\b|sredah|sredo/, 2],
  [/cetrt\w*/, 3], [/petek|petk\w*/, 4], [/sobot\w*/, 5], [/nedelj\w*/, 6],
];

const WD_WORD = 'ponedeljek|ponedeljk\\w*|torek|torkih|torka|torku|torki|sred[aeiou]\\b|sredah|sredo|cetrt\\w*|petek|petk\\w*|sobot\\w*|nedelj\\w*';
const AMBIGUOUS = new RegExp(`\\brazen\\b|\\b(prv\\w+|drug\\w+|tretj\\w+|cetrt\\w+|zadnj\\w+)\\s+(${WD_WORD})|(${WD_WORD})\\s*(do|-|–)\\s*(${WD_WORD})|\\d\\s*/\\s*\\d`);
// Things the app cannot hold yet: counts ("2x", "vsaj 16x", "9 izmen", hours), "one of these days", part of a day.
// They are reported with the reason instead of guessing. assumption: true.
const COUNTS = /\b\d+\s*(?:-\s*\d+\s*)?[x×]\b|\bvsaj\s+\d+\s*x|\b\d+(?:[.,]\d+)?\s*(?:h|ur|ure|uri)\b|\b\d+\s+izmen\w*|\b(?:dva|dve|tri|ena|eno|en)\s+od\b|\bzapored\w*/;
const ALTERNATIVE = /\d{1,2}\s*(?:\.\s*\d{1,2})?\s*\.?\s*\bali\b\s*\d{1,2}/;
const PART_OF_DAY = /\b(?:dopoldne|popoldne|dopoldan|popoldan|zvecer|potem)\b|\d\s*(?:am|pm)\b/;
// Words that may stand between two days of one list: "5. in 6.", "3., 4. ter 10.".
const LINK = /^[\s,;:.\-–—]*(?:\b(?:in|ter|ali|oz|pa|tudi)\b[\s,.]*)*$/;
const GREETING = /^(?:hvala|lp|lep\s+\w+|lepo\s+\w+|pozdrav\w*|zdravo|hej|hoj+|hei|spostovan\w*|ok)\b[^0-9]{0,40}$/;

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

interface DateRef { from: number; to: number; start: number; end: number; month?: number; /** A range that runs into another month: "12.6. - 2.7.". */ month2?: number; }

/** Day numbers (with optional month) and ranges in a piece of folded text. */
export function dateRefs(text: string): { refs: DateRef[]; used: Array<[number, number]> } {
  // "10", "10.", "10.2.", "10.2" (month without the closing dot) and "10 feb", "10.feb", "10febr". A time such as 13.00 or 20.30 is skipped.
  const tokenRe = new RegExp(`(?<![\\d:])(\\d{1,2})(?![\\d:])(?:\\s*\\.\\s*(\\d{1,2})(?![\\d:])\\.?|\\s*\\.?\\s*(${MON})\\b|(\\.)(?!\\d))?`, 'g');
  interface Tok { day: number; month?: number; start: number; end: number; hasDot: boolean; }
  const toks: Tok[] = [];
  for (let m = tokenRe.exec(text); m; m = tokenRe.exec(text)) {
    const day = Number(m[1]);
    let month: number | undefined;
    let end = m.index + m[0].length;
    const hasDot = m[4] !== undefined || m[3] !== undefined || m[2] !== undefined;
    if (m[2] !== undefined) {
      month = Number(m[2]);
      if ((month < 1 || month > 12) && /^\d{1,2}\.\d{2}\.?$/.test(m[0].trim())) continue; // a time, not a date
      // "10. 14." is two days, not a date with month 14.
      if (month < 1 || month > 12 || (month === day + 1 && /\.\s+\d/.test(m[0]))) { month = undefined; end = m.index + m[1].length + 1; tokenRe.lastIndex = end; }
    }
    if (m[3]) month = monthNumber(m[3]);
    if (day < 1 || day > 31) continue;
    toks.push({ day, month, start: m.index, end, hasDot });
  }
  const refs: DateRef[] = [];
  const used: Array<[number, number]> = [];
  // "5, 6 in 7": plain numbers joined by a comma or "in" are days when they form a list.
  const joined = (i: number) => i >= 0 && i + 1 < toks.length && /^\s*(,|in)\s*$/.test(text.slice(toks[i].end, toks[i + 1].start));
  const listed = (i: number) => joined(i) || joined(i - 1);
  // "-", "–", "do", "do vključno", "- do vključno z": a range between two days.
  const RANGE = /^\s*\.?\s*(?:-|–|—)?\s*(?:do(?:\s+vkljucno(?:\s+z)?)?)?\s*$/;
  for (let i = 0; i < toks.length; i++) {
    const a = toks[i];
    const b = toks[i + 1];
    const between = b ? text.slice(a.end, b.start) : '';
    if (b && /^\s*in\s*$/.test(between) && /\bmed\s*$/.test(text.slice(0, a.start)) && a.month === undefined && b.month === undefined) {
      // "med 8 in 14": the days between, without the two named.
      if (b.day - a.day >= 2) refs.push({ from: a.day + 1, to: b.day - 1, start: a.start, end: b.end });
      used.push([a.start, b.end]);
      i++;
    } else if (b && between.trim() && RANGE.test(between)) {
      const crossing = a.month !== undefined && b.month !== undefined && a.month !== b.month;
      refs.push({ from: a.day, to: b.day, start: a.start, end: b.end, month: crossing ? a.month : (b.month ?? a.month), month2: crossing ? b.month : undefined });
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
  /** For work elsewhere: the place as written, and the end time of "do 13.00". */
  label?: string;
  to?: string;
}
export interface SkippedLeaveDay { date: ISODate; reason: LeaveBlock; source: string }
export interface ClauseResult<T> { items: ClauseItem<T>[]; unknown: string[]; otherMonth: string[]; skipped: SkippedLeaveDay[]; }

/** "1. 2. 5. 6. 7.": three or more rising day numbers with dots are a list of days, not "1. 2." (1 February) and so on. */
function ascendingRun(run: string): string {
  const nums = run.match(/\d{1,2}/g)!.map(Number);
  return nums.every((n, i) => i === 0 || n > nums[i - 1]) ? nums.map((n) => `${n}.`).join(', ') : run;
}

/** Split free text into clauses: new line, ";" or a sentence end (a period before a capital letter). */
export function splitClauses(input: string): string[] {
  // "1. Okt. Dnevno": the period after a month name is not a sentence end.
  const guarded = input.replace(new RegExp(`(\\d\\s*\\.?\\s*${MON})\\.(?=\\s+[A-ZČŠŽ])`, 'gi'), '$1\u0001');
  return guarded.split(/\n+|;|·|•|\||[!?]+|(?<!\d)\.(?=\s+[A-ZČŠŽ])/).map((c) => c.replace(/\u0001/g, '.').trim()).filter(Boolean);
}

/**
 * Looks at the whole text before the clauses are read, the way a person reads a list:
 * - "kdaj ne morem:" followed by lines that are only dates gives those dates the same meaning;
 * - under "Prosim za fraj:" a line "7. Okt. Dnevno" means no day shift that day, "dnevno in nočno" means free;
 * - a month heading ("MAREC 2024:") is the month of the lines below it;
 * - greetings and list introductions are dropped, so that they are not reported as "not understood".
 */
export function prepareClauses<T>(clauses: string[], defs: KeywordDef<T>[]): { clauses: string[]; monthCtx: Array<number | undefined> } {
  const out = clauses.slice();
  const monthCtx: Array<number | undefined> = clauses.map(() => undefined);
  const prep = (c: string) => fixTypos(fold(c));
  let month: number | undefined;
  let carryIdx = -1, carryText = '', carryFree = false, carryUsed = false;
  const closeCarry = () => { if (carryIdx >= 0 && carryUsed) out[carryIdx] = ''; carryIdx = -1; carryUsed = false; };
  const monthHeading = new RegExp(`^(?:mesec\\s*:?\\s*)?(${MON})(?:\\s+\\d{4})?\\s*:?$`);
  clauses.forEach((c, i) => {
    const t = prep(c).trim();
    monthCtx[i] = month;
    if (GREETING.test(t)) { out[i] = ''; return; }
    const mh = t.match(monthHeading);
    if (mh) { closeCarry(); month = monthNumber(mh[1]); out[i] = ''; return; }
    const hits = keywordHits<T>(t, defs);
    const refs = dateRefs(t).refs;
    const colon = /:$/.test(c.trim());
    if (colon && !refs.length) {
      closeCarry();
      if (hits.length) { carryIdx = i; carryText = c.trim().replace(/:$/, ''); carryFree = hits.some((h) => String(h.type) === 'F'); }
      else if (!/\d/.test(t) && dateRefs(prep(clauses[i + 1] ?? '')).refs.length) out[i] = '';
      return;
    }
    if (carryIdx >= 0 && refs.length) {
      if (!hits.length) { out[i] = `${carryText} ${c}`; carryUsed = true; return; }
      if (carryFree && hits.every((h) => ['WD', 'WN'].includes(String(h.type)))) {
        const day = hits.some((h) => String(h.type) === 'WD'), night = hits.some((h) => String(h.type) === 'WN');
        const stripped = c.replace(/(?:dnevn\w*|denvn\w*|no[cč]n\w*)(?:\s+in\s+(?:dnevn\w*|no[cč]n\w*))?/gi, ' ');
        out[i] = `${day && !night ? 'brez dnevne' : night && !day ? 'brez nočne' : 'prosto'} ${stripped}`;
        carryUsed = true;
        return;
      }
    }
    if (hits.length || !refs.length) closeCarry();
  });
  closeCarry();
  return { clauses: out, monthCtx };
}

/** Generic reader: keywords (what), dates / weekdays (when). `clauses` may be given already pre-processed. */
export function parseClauses<T>(
  clauses: string[], month: YearMonth, holidays: Holiday[], defs: KeywordDef<T>[],
  defaultPriority: (t: T) => 'must' | 'nice', skipHolidays: (t: T) => boolean,
  monthCtx: Array<number | undefined> = [],
): ClauseResult<T> {
  const result: ClauseResult<T> = { items: [], unknown: [], otherMonth: [], skipped: [] };
  const monthNo = Number(month.slice(5, 7));
  const all = monthDates(month);
  const addUnknown = (u: string) => { if (!result.unknown.includes(u)) result.unknown.push(u); };
  clauses.forEach((clause, index) => {
    if (!clause.trim()) return;
    const text = fixTypos(fold(clause))
      .replace(/(\d{1,2}\s*\.\s*(?:\d{1,2}\.?|[a-z]{3,9}\.?)?)\s+dalje\b/g, '$1 do konca meseca')
      .replace(/do\s+konca\s+mesec\w*/g, 'do 31.')
      .replace(/(?<![\d.])\d{1,2}\.(?:\s+\d{1,2}\.){2,}(?!\d)/g, ascendingRun);
    const brackets = [...text.matchAll(/\([^)]*\)/g)].map((m) => [m.index!, m.index! + m[0].length] as [number, number]);
    // A keyword in brackets without a day of its own is an explanation ("(takrat ne more biti KU)"), not a wish.
    const hits = keywordHits(text, defs).filter((h) => {
      const br = brackets.find(([a, b]) => h.index >= a && h.index < b);
      return !br || dateRefs(text.slice(br[0], br[1])).refs.length > 0;
    });
    if (!hits.length) { result.unknown.push(COUNTS.test(text) || ALTERNATIVE.test(text) ? `${clause} (število izmen, ure ali izbira med dnevi: tega še ne znam, vpiši ročno)` : clause); return; }
    // Phrases that are easy to misread (exceptions, ordinals, weekday ranges, "15/1"): never guess.
    if (AMBIGUOUS.test(text)) { result.unknown.push(`${clause} (nejasno, vpiši ročno)`); return; }
    if (COUNTS.test(text) || ALTERNATIVE.test(text)) { result.unknown.push(`${clause} (število izmen, ure ali izbira med dnevi: tega še ne znam, vpiši ročno)`); return; }
    if (PART_OF_DAY.test(text)) { result.unknown.push(`${clause} (del dneva: vpiši ročno)`); return; }
    // "13.3. dnevno: izpit": a shift word with a reason and no day after it can mean "I want" or "I cannot". Never guess.
    if (hits.some((h) => ['WD', 'WN'].includes(String(h.type)) && /^\s*:\s*[^\d]+$/.test(text.slice(h.end)))) {
      result.unknown.push(`${clause} (ni jasno, ali želi ali ne more: vpiši ročno)`); return;
    }
    const ctx = monthCtx[index];
    let refs = dateRefs(text).refs.map((r) => (r.month === undefined && ctx !== undefined ? { ...r, month: ctx } : r));
    // "dopust do 12." with no start day runs from the first of the month.
    if (refs.length === 1 && refs[0].from === refs[0].to && refs[0].month2 === undefined && /\bdo\s*$/.test(text.slice(0, refs[0].start)) && !/\bod\b/.test(text)) {
      refs = [{ ...refs[0], from: 1 }];
    }
    const wd = weekdaysIn(text);
    // Days after "saj" / "ker" belong to the reason, not to the wish. A remark in brackets that only has dates
    // ("(vsaj do 18.10.)", "(Če bo problem za 27.1.)") does not take the days of the main sentence.
    const cut = text.search(/\b(?:saj|ker|kajti)\b/);
    if (cut > 0 && refs.some((r) => r.end <= cut)) refs = refs.filter((r) => r.end <= cut);
    const inRemark = (r: DateRef) => brackets.some(([a, b]) => r.start >= a && r.end <= b && !keywordHits(text.slice(a, b), defs).length);
    const weekdayOutside = wd.spans.some((sp) => !brackets.some(([a, b]) => sp[0] >= a && sp[1] <= b));
    if (refs.some((r) => !inRemark(r)) || weekdayOutside) refs = refs.filter((r) => !inRemark(r));
    // Days that belong together are only those joined by "," "in" "ter": a lone date elsewhere in the sentence is not guessed.
    const linked = (from: number, to: number) => LINK.test(text.slice(from, to).replace(new RegExp(`${WD_WORD}|vikend\\w*`, 'g'), ' '));
    const refTaken = new Set<DateRef>();
    const wdTaken = new Set<number>();
    const dateless: Array<{ index: number; end: number; type: T }> = [];
    const mine: Array<{ item: ClauseItem<T>; refs: number }> = [];
    // From the day next to the keyword outwards, as long as the days are joined by "," "in" "ter".
    const chain = (cand: DateRef[], fromEnd: boolean): DateRef[] => {
      if (!cand.length) return [];
      const out = fromEnd ? [cand[cand.length - 1]] : [cand[0]];
      if (fromEnd) { for (let k = cand.length - 2; k >= 0; k--) { if (linked(cand[k].end, out[0].start)) out.unshift(cand[k]); else break; } }
      else { for (let k = 1; k < cand.length; k++) { if (linked(out[out.length - 1].end, cand[k].start)) out.push(cand[k]); else break; } }
      return out;
    };
    hits.forEach((h, i) => {
      const prevEnd = i === 0 ? 0 : hits[i - 1].end;
      const nextStart = i + 1 < hits.length ? hits[i + 1].index : text.length;
      // Days inside a bracket that has a keyword of its own ("(15.2. LD UKC)") belong to that keyword.
      const foreign = (r: DateRef) => brackets.some(([a, b]) => r.start >= a && r.end <= b && !(h.index >= a && h.index < b) && hits.some((x) => x.index >= a && x.index < b));
      const pick = (lo: number, hi: number, fromEnd = false) => ({
        r: chain(refs.filter((r) => r.start >= lo && r.end <= hi && !refTaken.has(r) && !foreign(r)).sort((x, y) => x.start - y.start), fromEnd),
        w: wd.spans.map((sp, si) => ({ sp, si })).filter(({ sp, si }) => sp[0] >= lo && sp[1] <= hi && !wdTaken.has(si)),
      });
      let { r, w } = pick(h.end, nextStart);
      if (!r.length && !w.length) ({ r, w } = pick(prevEnd, h.end, true));
      r.forEach((x) => refTaken.add(x));
      w.forEach(({ si }) => wdTaken.add(si));
      const scope = text.slice(prevEnd, nextStart);
      const priority = NICE.test(scope) ? 'nice' : MUST.test(scope) ? 'must' : defaultPriority(h.type);
      const dates = new Set<ISODate>();
      const labels: string[] = [];
      for (const x of r) {
        // The part of the range that falls in this month ("12.6. - 2.7." in July is 1.-2.).
        let lo = x.from, hi = x.to, crossing = false;
        if (x.month !== undefined && x.month2 !== undefined) {
          const m1 = x.month, m2 = x.month2;
          crossing = true;
          if (monthNo === m1) { hi = all.length; }
          else if (monthNo === m2) { lo = 1; }
          else if (m1 < m2 ? monthNo > m1 && monthNo < m2 : monthNo > m1 || monthNo < m2) { lo = 1; hi = all.length; }
          else { result.otherMonth.push(text.slice(x.start, x.end).trim()); continue; }
        } else if (x.month !== undefined && x.month !== monthNo) {
          result.otherMonth.push(text.slice(x.start, x.end).trim() || `${x.from}.`);
          continue;
        } else if (x.from > x.to) {
          // A reversed range ("30. do 2.") spans two months: do not guess.
          addUnknown(`${text.slice(x.start, x.end).trim()} (obrnjen razpon, vpiši ročno)`);
          continue;
        }
        if (lo > all.length) { addUnknown(`${lo}. (ni v tem mesecu)`); continue; }
        // A range that runs past the end of the month ends with the month ("do konca meseca").
        all.filter((d) => Number(d.slice(8)) >= lo && Number(d.slice(8)) <= hi).forEach((d) => dates.add(d));
        labels.push(lo === hi ? dayLabel(lo) : hi >= all.length && !(crossing && lo === 1) ? `${lo}. do konca meseca` : crossing && lo === 1 ? `do ${hi}.` : `${lo}.–${hi}.`);
      }
      let expanded = r.some((x) => x.from !== x.to || x.month2 !== undefined);
      if (w.length) {
        expanded = true;
        const part = (si: number) => text.slice(wd.spans[si][0], wd.spans[si][1]);
        const named = w.filter(({ si }) => !/vikend|konec/.test(part(si)));
        const setOf = (list: typeof w) => new Set(list.map(({ si }) => (/vikend|konec/.test(part(si)) ? [5, 6] : WEEKDAY_STEMS.filter(([re]) => re.test(part(si))).map(([, n]) => n))).flat());
        if (!r.length) {
          // No date given: every such weekday of the month.
          const set = setOf(w);
          all.filter((d) => set.has(weekday(d))).forEach((d) => dates.add(d));
          labels.push(wd.label || 'izbrani dnevi v tednu');
        } else if (named.length) {
          // "v petek 15." : the named weekday has to fit the date. ("vikend 14.-16." is only a label, the dates stand.)
          const set = setOf(named);
          for (const d of [...dates]) if (!set.has(weekday(d))) dates.delete(d);
          if (!dates.size) { addUnknown(`${clause} (dan v tednu se ne ujema z datumom)`); return; }
        }
      }
      if (!dates.size) { if (!r.length && !w.length) dateless.push({ index: h.index, end: h.end, type: h.type }); return; }
      let list = [...dates].sort();
      // Leave never lands on a Saturday, Sunday or holiday (decision 24. 12. 2026): those days are skipped and reported.
      if (skipHolidays(h.type)) {
        const split = splitLeaveDays(list, holidays);
        split.skipped.forEach((s) => result.skipped.push({ ...s, source: clause }));
        list = split.allowed;
        if (!list.length) return;
      }
      const item: ClauseItem<T> = { dates: list, type: h.type, priority, source: clause, index, daysLabel: labels.join(', ') || `${list.length} dni`, expanded };
      if (String(h.type) === 'EXT') {
        const word = text.slice(h.index, h.end).replace(/^delam\s+/, '').trim();
        item.label = word.length <= 5 ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1);
        const t = text.slice(h.end, nextStart).match(/\bdo\s+(\d{1,2})[.:](\d{2})\b/);
        if (t && Number(t[1]) < 24 && Number(t[2]) < 60) item.to = `${t[1].padStart(2, '0')}:${t[2]}`;
      }
      result.items.push(item);
      mine.push({ item, refs: r.length });
    });
    // "porabim 3 dni" next to a range that holds another number of days: the sentence does not add up, so nothing is guessed.
    const said = text.match(/\b(\d{1,2})\s+(?:dni|dneve|dan)\b/);
    if (said && mine.length && mine.reduce((n, x) => n + x.item.dates.length, 0) !== Number(said[1])) {
      for (const x of mine) result.items.splice(result.items.indexOf(x.item), 1);
      result.skipped = result.skipped.filter((k) => k.source !== clause);
      addUnknown(`${clause} (število dni ne ustreza datumom: vpiši ročno)`);
      return;
    }
    // A keyword that found no day: harmless when it only repeats or explains ("LD ZD", "nočno lahko", a place after the days),
    // otherwise the clause is reported, so that nothing is lost silently.
    let unclear = false;
    for (const d of dateless) {
      if (mine.some((p) => String(p.item.type) === String(d.type))) continue;
      if (mine.length && String(d.type) === 'EXT') continue;
      if (/^\s*(lahko|je\s+ok|ok|tudi)\b/.test(text.slice(d.end))) continue;
      if (mine.length) { unclear = true; addUnknown(`${clause} (del stavka brez datuma: »${text.slice(d.index, d.end)}«)`); }
      else addUnknown(clause);
    }
    // Which day belongs to which keyword is not certain here: a keyword took several separate days and another found none.
    if (unclear) {
      for (const p of mine.filter((x) => x.refs > 1)) {
        result.items.splice(result.items.indexOf(p.item), 1);
        addUnknown(`${clause} (ne vem, kateri datum sodi k čemu: vpiši ročno)`);
      }
    }
    for (const r of refs) if (!refTaken.has(r)) addUnknown(`${clause} (datum brez opisa: »${text.slice(r.start, r.end).trim()}«)`);
  });
  return result;
}

const NUM_WORDS: Record<string, number> = { en: 1, ena: 1, eno: 1, dva: 2, dve: 2, tri: 3, stiri: 4, pet: 5 };
const numOf = (w: string) => NUM_WORDS[w] ?? Number(w);
const NO_CONSECUTIVE = /\bne\s+zapored\w*|\bnista\s+zapored\w*|\bniso\s+zapored\w*|\bne\s+(?:dva|dve)\s+(?:dni\s+)?zapored\w*|\bne\s+en\s+za\s+drugim/;
const ALWAYS = /\b(?:kot\s+vedno|vedno|stalno|trajno|vsak\s+mesec|kot\s+obicajno|kot\s+ponavadi)\b/;
/** "2x izmed 10, 13, 14", "dve nocni izmed 10. 13. 14.", "2 od teh dni: 10, 13": "N out of these days". */
const PICK_OF = /(\b\d{1,2}|\bena|\beno|\ben|\bdva|\bdve|\btri|\bstiri)\s*(?:x|×)?\s*(nocn\w*|dnevn\w*|prost\w*)?\s*(?:izmen\w*\s+|dni\s+|dan\s+)?(?:izmed|od\s+teh(?:\s+dni)?|od\s+naslednjih(?:\s+dni)?)\s*:?/;
const WANT_COUNT: Array<[RegExp, (m: RegExpMatchArray) => { min?: number; max?: number }]> = [
  [/\b(\d{1,2})\s*[-–]\s*(\d{1,2})\s*(?:x|×|izmen\w*)/, (m) => ({ min: Number(m[1]), max: Number(m[2]) })],
  [/\bvsaj\s+(\d{1,2})\s*(?:x|×|izmen\w*)/, (m) => ({ min: Number(m[1]) })],
  [/\b(?:najvec|največ|kvecjemu|ne\s+vec\s+kot)\s+(\d{1,2})\s*(?:x|×|izmen\w*)/, (m) => ({ max: Number(m[1]) })],
  [/\b(?:pisi|dodeli|daj|razporedi)\s+me\s+(\d{1,2})\s*(?:x|×)/, (m) => ({ min: Number(m[1]), max: Number(m[1]) })],
  [/\b(?:zelim|bi)\s+(\d{1,2})\s+izmen\w*/, (m) => ({ min: Number(m[1]), max: Number(m[1]) })],
  [/\b(\d{1,2})\s*(?:x|×)\s+(?:na\s+mesec|v\s+mesecu|mesecno)/, (m) => ({ min: Number(m[1]), max: Number(m[1]) })],
];

/**
 * Reads the extras that need the whole sentence before the day reader runs: the wanted number of shifts and "N out of these
 * days" / "A ali B" alternatives. Returns the clauses that are left for the normal reader plus what was found.
 */
function extractExtras(
  clauses: string[], month: YearMonth, holidays: Holiday[], monthCtx: Array<number | undefined>,
): { rest: string[]; restCtx: Array<number | undefined>; wanted?: ParsedWishText['wantedShifts']; groups: ParsedWishItem[]; unknown: string[]; otherMonth: string[]; skipped: SkippedLeaveDay[] } {
  const rest: string[] = [];
  const restCtx: Array<number | undefined> = [];
  const groups: ParsedWishItem[] = [];
  const unknown: string[] = [];
  const otherMonth: string[] = [];
  const skipped: SkippedLeaveDay[] = [];
  let wanted: ParsedWishText['wantedShifts'];
  const read = (c: string, ctx: number | undefined) => { rest.push(c); restCtx.push(ctx); };
  clauses.forEach((clause, i) => {
    const ctx = monthCtx[i];
    const text = fixTypos(fold(clause));
    // 1) wanted number of shifts: only when the clause holds no day at all, otherwise "15x" could belong to something else.
    if (!dateRefs(text.replace(/\d{1,2}\s*[-–]\s*\d{1,2}\s*(?:x|×|izmen\w*)/g, ' ')).refs.length) {
      for (const [re, f] of WANT_COUNT) {
        const m = text.match(re);
        // Plausible monthly numbers only: "vsaj 1x:" before a list of days is about those days, not about the month.
        const f0 = m ? f(m) : undefined;
        if (m && f0 && [f0.min, f0.max].every((v) => v === undefined || (v >= 4 && v <= 31)) && !/:\s*$/.test(text.trim())) { wanted = { ...(wanted ?? { source: clause }), ...f0, source: wanted ? `${wanted.source}; ${clause}` : clause }; return; }
      }
    }
    // 2) "N out of these days".
    const pm = text.match(PICK_OF);
    if (pm) {
      const n = numOf(pm[1]);
      const head = (text.slice(0, pm.index!) + ' ' + (pm[2] ?? '') + ' ').trim();
      const tail = text.slice(pm.index! + pm[0].length);
      const noConsecutive = NO_CONSECUTIVE.test(text);
      const body = `${head} ${tail}`.replace(NO_CONSECUTIVE, ' ');
      const r = parseClauses<WishType>([body], month, holidays, KEYWORDS, (t) => wishInfo(t).defaultPriority, (t) => t === 'LD', [ctx]);
      const type = r.items[0]?.type;
      const okType = type === 'WD' || type === 'WN' || type === 'F';
      if (r.items.length && okType && r.items.every((x) => x.type === type) && Number.isFinite(n) && n >= 1) {
        const dates = [...new Set(r.items.flatMap((x) => x.dates))].sort();
        if (dates.length >= 2 && n < dates.length) {
          groups.push({ dates, type, priority: 'nice', source: clause, daysLabel: `${n} izmed ${dates.length} dni`, pick: n, ...(noConsecutive ? { noConsecutive } : {}) });
          otherMonth.push(...r.otherMonth); skipped.push(...r.skipped);
          return;
        }
      }
      unknown.push(`${clause} (izbira med dnevi: ne razumem, vpiši z gumbom »Izmed teh dni«)`);
      return;
    }
    // 3) "nocno 10. ali 13.": one of the days, never both.
    if (ALTERNATIVE.test(text) && !COUNTS.test(text)) {
      const body = text.replace(/\s+ali\s+/g, ', ');
      const r = parseClauses<WishType>([body], month, holidays, KEYWORDS, (t) => wishInfo(t).defaultPriority, (t) => t === 'LD', [ctx]);
      const type = r.items[0]?.type;
      if (r.items.length === 1 && !r.unknown.length && (type === 'WD' || type === 'WN' || type === 'F') && r.items[0].dates.length >= 2) {
        groups.push({ dates: r.items[0].dates, type, priority: 'nice', source: clause, daysLabel: `1 izmed ${r.items[0].dates.length} dni`, pick: 1, ...(NO_CONSECUTIVE.test(text) ? { noConsecutive: true } : {}) });
        otherMonth.push(...r.otherMonth);
        return;
      }
    }
    read(clause, ctx);
  });
  return { rest, restCtx, wanted, groups, unknown, otherMonth, skipped };
}

function parseOne(clauses: string[], ctx: Array<number | undefined>, month: YearMonth, holidays: Holiday[]) {
  return parseClauses<WishType>(clauses, month, holidays, KEYWORDS, (t) => wishInfo(t).defaultPriority, (t) => t === 'LD', ctx);
}
const toItem = ({ dates, type, priority, source, daysLabel, label, to }: ClauseItem<WishType>): ParsedWishItem => (
  { dates, type, priority, source, daysLabel, ...(label ? { label } : {}), ...(to ? { to } : {}) });

/** Parse the whole text for a month. Never throws; what is not understood goes to `unknown`. */
export function parseWishText(input: string, month: YearMonth, holidays: Holiday[] = []): ParsedWishText {
  const pre = prepareClauses(splitClauses(input), KEYWORDS);
  const ex = extractExtras(pre.clauses, month, holidays, pre.monthCtx);
  const r = parseOne(ex.rest, ex.restCtx, month, holidays);
  const items = [...r.items.map(toItem), ...ex.groups];
  // "Kot vedno brez nočne ob četrtkih": a weekday rule with no day in the sentence can be kept as a standing wish.
  for (const it of items) {
    const t = fold(it.source);
    if (it.pick || !ALWAYS.test(t) || dateRefs(t).refs.length) continue;
    const wd = weekdaysIn(t).days;
    if (wd.length && ['XN', 'XD', 'X', 'WN', 'WD', 'F'].includes(it.type)) it.standingWeekdays = wd;
  }
  // Days that name another month explicitly: the same text read for that month, keeping only clauses the main month did not use.
  const used = new Set(items.map((x) => x.source));
  const otherMonthItems: NonNullable<ParsedWishText['otherMonthItems']> = [];
  if (r.otherMonth.length || ex.otherMonth.length) {
    for (const k of [1, 2, -1]) {
      const m = addMonths(month, k);
      const ro = parseOne(ex.rest, ex.restCtx, m, holidays);
      const its = ro.items.filter((x) => !used.has(x.source)).map(toItem);
      if (its.length) otherMonthItems.push({ month: m, items: its });
    }
  }
  return {
    items,
    unknown: [...r.unknown, ...ex.unknown], otherMonth: [...r.otherMonth, ...ex.otherMonth], skipped: [...r.skipped, ...ex.skipped],
    ...(ex.wanted ? { wantedShifts: ex.wanted } : {}),
    ...(otherMonthItems.length ? { otherMonthItems } : {}),
  };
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
