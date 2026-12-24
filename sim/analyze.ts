// Simulation B7: analysis of the February 2027 draft that the app made from the submitted wishes (state snapshot after B7).
import { readFileSync, writeFileSync } from 'node:fs';
import '../src/data/db';
import { checkRules, checkConsecutive } from '../src/domain/rules';
import { wishesForPerson, wishViolation } from '../src/domain/scheduleWishes';
import { personMonthStats } from '../src/domain/hours';
import { shiftTypeMap } from '../src/domain/shiftTypes';

const st = JSON.parse(readFileSync(process.argv[2] ?? 'sim-results/state-after-B7.json', 'utf8')).tables;
const month = '2027-02';
const ver = st.versions.find((v: any) => v.month === month && v.unit === 'EZB' && v.status === 'draft') ?? st.versions.find((v: any) => v.month === month && v.unit === 'EZB');
const rows = st.assignments.filter((a: any) => a.versionId === ver.id);
const types = st.shiftTypes; const map = shiftTypeMap(types);
const dates = Array.from({ length: 28 }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
const out: any = { version: ver.id, rows: rows.length };
out.hard = checkRules(rows, types).map((v: any) => `${v.personId} ${v.date}: ${v.message}`);
out.runs = checkConsecutive(rows, types).map((v: any) => `${v.personId} ${v.date}: ${v.message}`);
// Rest across the month boundary: last night(s) of the previous month against the first day of this one.
const bestPrev = new Map<string, any>();
for (const v of st.versions.filter((x: any) => x.status === 'published' && x.month === '2027-01')) { if (!bestPrev.has(v.unit) || bestPrev.get(v.unit).number < v.number) bestPrev.set(v.unit, v); }
const prevIds = new Set([...bestPrev.values()].map((v: any) => v.id));
const prev = st.assignments.filter((a: any) => prevIds.has(a.versionId) && a.date >= '2027-01-30');
out.boundary = checkRules([...prev, ...rows], types).filter((v: any) => v.date === '2027-02-01' || v.date === '2027-01-31').map((v: any) => `${v.personId} ${v.date}: ${v.message}`);
const persons = st.persons.filter((p: any) => rows.some((r: any) => r.personId === p.id));
const hard: string[] = []; const soft: string[] = [];
for (const p of persons) {
  const w = wishesForPerson(p.id, dates, st.wishes, st.standingWishes);
  for (const r of rows.filter((x: any) => x.personId === p.id)) {
    const v = wishViolation(w.get(r.date), map.get(r.code));
    if (v) (v.hard ? hard : soft).push(`${p.displayName} ${r.date} ${r.code}: ${v.message}`);
  }
}
out.wishHard = hard; out.wishSoft = soft;
out.persons = persons.map((p: any) => { const mine = rows.filter((r: any) => r.personId === p.id); const s = personMonthStats(p, month, mine, types, st.holidays); return { id: p.id, name: p.displayName, pct: p.employmentPct, shifts: s.shifts, nights: s.nights, weekend: s.weekendShifts, abs: s.absenceDays, hours: s.hours, obligation: s.obligation, balance: s.balance }; });
const sh = out.persons.map((p: any) => p.shifts); const nt = out.persons.map((p: any) => p.nights);
out.summary = { people: out.persons.length, shiftsMin: Math.min(...sh), shiftsMax: Math.max(...sh), nightsMin: Math.min(...nt), nightsMax: Math.max(...nt), balanceWorst: out.persons.reduce((m: any, p: any) => (p.balance < m.balance ? p : m)).name + ' ' + Math.min(...out.persons.map((p: any) => p.balance)) };
const full = out.persons.filter((p: any) => p.pct === 100);
out.summary.full100 = { n: full.length, balanceMin: Math.min(...full.map((p: any) => p.balance)), balanceMax: Math.max(...full.map((p: any) => p.balance)) };
writeFileSync('sim-results/analysis-B7.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ rows: out.rows, hardRuleViolations: out.hard.length, runsOver4: out.runs.length, mustWishViolated: out.wishHard.length, softWishMismatch: out.wishSoft.length, ...out.summary }, null, 1));
console.log('boundary (prejšnji mesec → 1. 2.):', out.boundary);
console.log('hard:', out.hard.slice(0, 5)); console.log('runs:', out.runs.slice(0, 5)); console.log('wishHard:', out.wishHard.slice(0, 5));
