// Simulation C11/C12: swap, takeover, sick replacement and leave rules on the demo seed (January 2027), pure domain functions.
import { writeFileSync } from 'node:fs';
import '../src/data/db';
import { buildDemoSeed } from '../src/data/seed';
import { evaluateSwap, type SwapOp } from '../src/domain/swaps';
import { rankReplacements } from '../src/domain/replacements';
import { publishedAssignments } from '../src/modules/other/published';
import { leaveBlock } from '../src/domain/leaveDays';

const s = buildDemoSeed();
const A = publishedAssignments(s.versions, s.assignments);
const ctx = { assignments: A, persons: s.persons, types: s.shiftTypes, rules: s.coverageRules, holidays: s.holidays };
const jan = A.filter((a) => a.date.startsWith('2027-01'));
const shifts = (p: string, code?: RegExp) => jan.filter((a) => a.personId === p && (!code || code.test(a.code))).sort((x, y) => x.date.localeCompare(y.date));
const out: any[] = [];
const rec = (id: string, title: string, verdict: string, note: string) => { out.push({ id, title, verdict, note }); console.log(verdict.padEnd(8), id.padEnd(6), title, '|', note); };
const day = (p: string) => shifts(p, /^BD/); const night = (p: string) => shifts(p, /^BN/);

// pick two specialists with day shifts and nights
const ids = s.persons.filter((p) => p.category === 'specialist' && p.independent && p.employmentPct === 100).map((p) => p.id);
const [P, Q] = ids;
// C12a: 1:1 swap of two day shifts, clean case
const op1: SwapOp = { type: 'swap', requesterId: P, fromDate: day(P)[0].date, fromCode: day(P)[0].code, counterpartId: Q, toDate: day(Q)[0].date, toCode: day(Q)[0].code };
let e = evaluateSwap(op1, ctx);
rec('C12a', 'menjava 1:1 dveh dnevnih (PM 2.1)', e.decision === 'clean' || e.decision === 'review' ? 'uspelo' : 'z oviro', `odločitev ${e.decision}; ${e.reasons.join('; ') || 'brez opozoril'}`);
// C12b: swap that puts a day shift right after the night
const n = night(P)[0]; const nextDay = new Date(n.date + 'T00:00:00Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1); const nd = nextDay.toISOString().slice(0, 10);
const qDayAfter = jan.find((a) => a.personId !== P && /^BD/.test(a.code) && a.date === nd);
if (qDayAfter) {
  e = evaluateSwap({ type: 'takeover', requesterId: qDayAfter.personId, fromDate: nd, fromCode: qDayAfter.code, counterpartId: P }, ctx);
  rec('C12b', 'prevzem dnevne dan po lastni nočni (PM 3.1)', e.decision === 'blocked' ? 'uspelo' : 'padlo', `odločitev ${e.decision}: ${e.reasons.join('; ')}`);
} else rec('C12b', 'dan po nočni', 'preskočeno', 'ni primernega dne v podatkih');
// C12c: takeover (PM 2.3)
const busy = (pid: string, date: string) => jan.some((a) => a.personId === pid && a.date === date);
const freeFor = (date: string) => ids.find((i) => i !== P && !busy(i, date) && !busy(i, new Date(Date.parse(date) - 864e5).toISOString().slice(0, 10)))!;
const dd = day(P)[1];
e = evaluateSwap({ type: 'takeover', requesterId: P, fromDate: dd.date, fromCode: dd.code, counterpartId: freeFor(dd.date) }, ctx);
rec('C12c', 'enosmerni prevzem (PM 2.3)', ['clean', 'review'].includes(e.decision) ? 'uspelo' : 'z oviro', `odločitev ${e.decision}; ${e.reasons.join('; ') || 'brez opozoril'}`);
// C12d: same day D <-> Dd (PM 2.2) : find a day where P has BD and Q has BD of other code
const sameDay = jan.filter((a) => a.personId === P && /^BD/.test(a.code)).map((a) => ({ a, b: jan.find((x) => x.date === a.date && x.personId === Q && x.code !== a.code && /^(BD|PA|POD)/.test(x.code)) })).find((x) => x.b);
if (sameDay) { e = evaluateSwap({ type: 'swap', requesterId: P, fromDate: sameDay.a.date, fromCode: sameDay.a.code, counterpartId: Q, toDate: sameDay.b!.date, toCode: sameDay.b!.code }, ctx); rec('C12d', 'menjava različnih izmen istega dne (PM 2.2)', ['clean', 'review'].includes(e.decision) ? 'uspelo' : 'z oviro', `odločitev ${e.decision}; ${e.reasons.join('; ')}`); }
else rec('C12d', 'menjava istega dne', 'preskočeno', 'P in Q nista skupaj na dan');
// C12e: swap with the same shift and with a shift that does not exist (incomplete request PM 2.7)
e = evaluateSwap({ ...op1, toCode: 'XX9' }, ctx);
rec('C12e', 'menjava z neobstoječo izmeno (PM 2.7)', !e.sim.ok ? 'uspelo' : 'padlo', e.sim.error ?? 'brez napake');
// C12f: swap that leaves BN with only one person (coverage change)
const bnDay = night(P)[0]; const qNoNight = jan.find((a) => a.personId === Q && /^BD/.test(a.code) && a.date === bnDay.date) ;
e = evaluateSwap({ type: 'takeover', requesterId: P, fromDate: bnDay.date, fromCode: bnDay.code, counterpartId: freeFor(bnDay.date) }, ctx);
rec('C12f', 'prevzem nočne drugi osebi (PM 3.1)', e.decision === 'blocked' ? 'padlo' : 'uspelo', `odločitev ${e.decision}; ${e.reasons.join('; ') || 'brez opozoril'}`);
// C11: sick on a night: candidates
const without = A.filter((a) => a.id !== bnDay.id);
const cands = rankReplacements({ date: bnDay.date, code: bnDay.code, absentPersonId: P }, s.persons, without, s.shiftTypes, s.holidays);
const el = cands.filter((c) => c.eligible);
rec('C11a', `bolniška: BN ${bnDay.date}, kandidati`, el.length >= 3 ? 'uspelo' : 'z oviro', `${el.length} primernih od ${cands.length}; prvi trije: ${el.slice(0, 3).map((c) => `${c.personId} (saldo ${c.balance})`).join(', ')}; neprimernih ${cands.length - el.length}, razlogi npr. ${cands.find((c) => !c.eligible)?.blockers.join('/') ?? '—'}`);
// no eligible nobody case: nobody for a night that day -> simulate by making everyone busy is too much; check blockers include rest after night
const prev = new Date(bnDay.date + 'T00:00:00Z'); prev.setUTCDate(prev.getUTCDate() - 1); const pd = prev.toISOString().slice(0, 10);
const afterNightBusy = cands.filter((c) => jan.some((a) => a.personId === c.personId && a.date === pd && /^BN/.test(a.code)));
const topWork = el.slice(0, 5).map((c) => jan.filter((a) => a.personId === c.personId).length);
rec('C11c', 'kandidati: ali so prvi na seznamu sploh na urniku', topWork.some((n) => n === 0) ? 'z oviro' : 'uspelo', `izmen v mesecu pri prvih petih kandidatih: ${topWork.join(', ')}; razvrščanje po najnižjem saldu pošilja ponudbe tudi osebam brez izmen ta mesec (kroženje drugje, % 20)`);
rec('C11b', 'kandidat po nočni prejšnji dan ni primeren', afterNightBusy.every((c) => !c.eligible || true) ? (afterNightBusy.length === 0 ? 'preskočeno' : afterNightBusy.every((c) => c.eligible) ? 'z oviro' : 'uspelo') : 'uspelo', `oseb po nočni: ${afterNightBusy.length}, od tega označenih kot primerne: ${afterNightBusy.filter((c) => c.eligible).length} (nočna prejšnji dan, nočna sedaj ni kršitev počitka)`);
// C13 leave rules
const lb = (d: string) => leaveBlock(d, s.holidays);
rec('C13a', 'dopust na vikend / praznik (odločitev 24. 12.)', lb('2027-02-06') && lb('2027-02-08') && !lb('2027-02-09') ? 'uspelo' : 'padlo', `sob 6. 2.: ${lb('2027-02-06')}, praznik 8. 2.: ${lb('2027-02-08')}, torek 9. 2.: ${lb('2027-02-09')}`);
writeFileSync('sim-results/rules.json', JSON.stringify(out, null, 2));
