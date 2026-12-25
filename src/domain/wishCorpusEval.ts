// Scores the free-text parser against the synthetic corpus in wishCorpus.ts (see there for what "gold" means).
import { isWeekend, monthDates, weekday } from './dates';
import { planWishItems, parseWishText } from './wishText';
import { WISH_CORPUS, type CorpusCase } from './wishCorpus';

export type Outcome = 'correct' | 'flagged' | 'partial' | 'missed-flagged' | 'missed-silent' | 'wrong';

function expand(month: string, type: string, spec: string): string[] {
  const all = monthDates(month);
  const days = new Set<string>();
  for (const part of spec.split(',')) {
    if (part === 'all') all.forEach((d) => days.add(d));
    else if (/^w\d$/.test(part)) all.filter((d) => weekday(d) === Number(part[1])).forEach((d) => days.add(d));
    else {
      const [a, b] = part.split('-').map(Number);
      all.filter((d) => Number(d.slice(8)) >= a && Number(d.slice(8)) <= (b ?? a)).forEach((d) => days.add(d));
    }
  }
  return [...days].filter((d) => !(type === 'LD' && isWeekend(d))).map((d) => `${type}|${d}`);
}

export interface CaseResult { c: CorpusCase; outcome: Outcome; got: string[]; want: string[]; unknown: string[] }

export function scoreCase(c: CorpusCase): CaseResult {
  const r = parseWishText(c.text, c.month, []);
  // Alternatives ("2 of these days") carry their count in the key: WN*2 = two nights of the listed days, WN*2n = and not in a row.
  const key = (i: { type: string; pick?: number; noConsecutive?: boolean }) => `${i.type}${i.pick ? `*${i.pick}${i.noConsecutive ? 'n' : ''}` : ''}`;
  const got = new Set(planWishItems(r.items).flatMap((i) => i.dates.map((d) => `${key(i)}|${d}`)));
  const want = new Set((c.e ?? []).flatMap(([t, s]) => expand(c.month, t, s)));
  // A wish for the number of shifts in the month (from, to).
  if (c.w) want.add(`WANT|${c.w[0]}|${c.w[1]}`);
  if (r.wantedShifts) got.add(`WANT|${r.wantedShifts.min ?? null}|${r.wantedShifts.max ?? null}`);
  let outcome: Outcome;
  if (c.e === null) outcome = got.size ? 'wrong' : 'flagged';
  else if (want.size === 0) outcome = got.size ? 'wrong' : 'correct';
  else {
    const hit = [...got].filter((g) => want.has(g)).length;
    const extra = got.size - hit;
    if (hit === want.size && !extra) outcome = 'correct';
    else if (extra) outcome = 'wrong';
    else if (hit === 0) outcome = r.unknown.length ? 'missed-flagged' : 'missed-silent';
    else outcome = r.unknown.length ? 'partial' : 'missed-silent';
  }
  return { c, outcome, got: [...got].sort(), want: [...want].sort(), unknown: r.unknown };
}

export function scoreCorpus(cases: CorpusCase[] = WISH_CORPUS) {
  const results = cases.map(scoreCase);
  const count = (o: Outcome) => results.filter((x) => x.outcome === o).length;
  const wishCases = results.filter((x) => x.c.e !== null && x.c.e.length > 0);
  const understood = wishCases.filter((x) => x.outcome === 'correct').length;
  // Day level: how many gold (type, day) pairs are read right, and how many entries are wrong.
  let want = 0, hit = 0, extra = 0;
  for (const x of results) {
    const w = new Set(x.want);
    want += w.size; hit += x.got.filter((g) => w.has(g)).length; extra += x.got.filter((g) => !w.has(g)).length;
  }
  return {
    results, total: results.length, wishCases: wishCases.length, understood,
    correct: count('correct'), flagged: count('flagged'), partial: count('partial'),
    missedFlagged: count('missed-flagged'), missedSilent: count('missed-silent'), wrong: count('wrong'),
    dayWant: want, dayHit: hit, dayWrong: extra,
  };
}
