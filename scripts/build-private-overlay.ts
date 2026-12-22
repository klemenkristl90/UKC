// Builds private/overlay.json for the PRIVATE preview (npm run build:perspective): wishes read from e-mails, payslips and a
// draft schedule made with the app's own proposal rules. Inputs live in private/ (never committed); this file holds no data.
//   npx tsx scripts/build-private-overlay.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { proposeSchedule } from '../src/domain/autoSchedule';
import { monthDates } from '../src/domain/dates';
import { scheduleTargets } from '../src/domain/scheduleTargets';
import { personMonthStats } from '../src/domain/hours';
import { wishesForPerson, type DayWish } from '../src/domain/scheduleWishes';
import { shiftTypeMap } from '../src/domain/shiftTypes';
import { buildRealSeed, REAL_ADMIN_ID } from '../src/data/seed-real';
import type { Assignment, ISODate, Payslip, ScheduleVersion, Wish, WishSubmission } from '../src/domain/types';

interface Input {
  month: string; wishes: Wish[]; submissions: WishSubmission[]; flags: string[];
  plan: { exclude: string[]; targets: Record<string, number>; noNights: string[]; noWeekdays: Record<string, number[]> };
}
const read = <T>(f: string, fallback: T): T => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as T : fallback);
const files = process.argv.slice(2);
const inp = read<Input | null>(files[0] ?? 'private/wishes-2027-02.json', null);
const payslips = read<Payslip[]>('private/payslips.json', []).map(({ fileData: _f, ...p }) => p as Payslip);
if (!inp) throw new Error('Ni vhodne datoteke z željami.');

const seed = buildRealSeed();
const { month } = inp;
const [y, m] = month.split('-').map(Number);
const dates = monthDates(month);
const types = seed.shiftTypes;
const map = shiftTypeMap(types);
const isShift = (code: string) => map.get(code)?.kind === 'shift';
const versionOf = (mo: string) => seed.versions.find((v) => v.month === mo && v.unit === 'EZB' && v.status === 'published')?.id;
const shiftsIn = (mo: string, pid: string) => seed.assignments.filter((a) => a.versionId === versionOf(mo) && a.personId === pid && isShift(a.code)).length;
const prevMonths = [1, 2, 3].map((k) => { const d = new Date(Date.UTC(y, m - 1 - k, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; });

// Who is on the board: specialists and residents who worked on it in one of the last three months.
const people = seed.persons.filter((p) => (p.category === 'specialist' || p.category === 'specializant') && !inp.plan.exclude.includes(p.id) && prevMonths.some((mo) => shiftsIn(mo, p.id) > 0));
const targets = new Map<string, number>();

const vid = `ver_EZB_${month}_1`;
const version: ScheduleVersion = { id: vid, month, unit: 'EZB', status: 'draft', number: 1, createdBy: REAL_ADMIN_ID, createdAt: '2026-12-22T10:30:00Z' };
const existing: { personId: string; date: ISODate; code: string }[] = [];
const has = (pid: string, date: string) => existing.some((e) => e.personId === pid && e.date === date);
const onBoard = new Set(people.map((p) => p.id));
// 1. Leave and education from the wishes go into the grid as they are.
for (const w of inp.wishes) if ((w.type === 'LD' || w.type === 'SI') && onBoard.has(w.personId)) existing.push({ personId: w.personId, date: w.date, code: w.type });
// 2. Shifts a person asked for by date ("must") are entered first, on the first free code of the group.
const free = (date: string, group: string, max: number) => {
  const used = new Set(existing.filter((e) => e.date === date).map((e) => e.code));
  return types.filter((t) => t.group === group && t.kind === 'shift' && (!t.unit || t.unit === 'EZB')).map((t) => t.code).sort().slice(0, max).find((c) => !used.has(c));
};
const asked: string[] = [];
const doneGroups = new Set<string>();
for (const w of [...inp.wishes].sort((a, b) => Number(b.priority === 'must') - Number(a.priority === 'must') || a.date.localeCompare(b.date))) {
  if ((w.type !== 'WD' && w.type !== 'WN') || !onBoard.has(w.personId) || has(w.personId, w.date)) continue;
  // "One of these days": only the first day of the group that is still free.
  if (w.altGroup) { if (doneGroups.has(w.altGroup)) continue; doneGroups.add(w.altGroup); }
  const code = w.type === 'WD' ? free(w.date, 'BD', 4) : free(w.date, 'BN', 2);
  if (code) { existing.push({ personId: w.personId, date: w.date, code }); asked.push(`${w.personId} ${w.date} ${code}`); }
}
// 3. The rest by the app's proposal rules. Limits the administrator knows about but nobody entered as a wish are added here only.
const wishes = new Map<string, Map<ISODate, DayWish[]>>(people.map((p) => [p.id, wishesForPerson(p.id, dates, inp.wishes, [], { notes: false })]));
const block = (pid: string, date: string, type: DayWish['type']) => {
  const days = wishes.get(pid); if (!days) return;
  days.set(date, [...(days.get(date) ?? []), { type, priority: 'must', standing: true }]);
};
for (const pid of inp.plan.noNights) for (const d of dates) block(pid, d, 'XN');
for (const [pid, wds] of Object.entries(inp.plan.noWeekdays)) for (const d of dates) if (wds.includes((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7)) block(pid, d, 'X');
// Target per person: a balance of 0, or the usual number of shifts for people who also work elsewhere (src/domain/scheduleTargets.ts).
const pastIds = new Set(prevMonths.map(versionOf));
const aims = scheduleTargets({ month, people, history: seed.assignments.filter((a) => pastIds.has(a.versionId)), existing, types, holidays: seed.holidays });
for (const t of aims) {
  const away = existing.filter((e) => e.personId === t.personId && !isShift(e.code)).length;
  targets.set(t.personId, inp.plan.targets[t.personId] !== undefined ? inp.plan.targets[t.personId] + away : t.entries);
}
// Trauma posts (PA1D, PAN) first, only for the people who held them in the last three months; then EzB days and nights for everyone.
const heldPa = (pid: string) => prevMonths.some((mo) => seed.assignments.some((a) => a.versionId === versionOf(mo) && a.personId === pid && map.get(a.code)?.group?.startsWith('PA')));
const base = { month, dates, wishes, types, rules: seed.coverageRules, holidays: seed.holidays, targets };
const pa = proposeSchedule({ ...base, people: people.filter((p) => heldPa(p.id)), existing, groups: ['PA1D', 'PAN'], unit: 'EZP' });
// The workbook writes the single trauma night as PAN.
for (const e of pa.edits) if (e.value === 'PA1N' && map.has('PAN')) e.value = 'PAN';
const withPa = [...existing, ...pa.edits.map((e) => ({ personId: e.rowId, date: e.colId, code: e.value }))];
const ezb = proposeSchedule({ ...base, people, existing: withPa, groups: ['BD', 'BN'], unit: 'EZB', topUp: { groups: ['BD'], extraPerDay: 2, only: new Set(aims.filter((t) => t.basis === 'balance').map((t) => t.personId)) } });
const res = { edits: [...pa.edits, ...ezb.edits], gaps: [...pa.gaps, ...ezb.gaps], load: ezb.load };

const all = [...existing.map((e) => ({ ...e, source: 'manual' as const })), ...res.edits.map((e) => ({ personId: e.rowId, date: e.colId, code: e.value, source: 'generator' as const }))];
const assignments: Assignment[] = all.map((a) => ({ id: `as_${a.personId}_${month}_${Number(a.date.slice(8))}`, versionId: vid, personId: a.personId, date: a.date, code: a.code, source: a.source }));

// Report: gaps, load against the target, soft wishes the proposal went against.
const name = new Map(seed.persons.map((p) => [p.id, p.displayName]));
const against: string[] = [];
for (const a of assignments) {
  if (!isShift(a.code)) continue;
  const night = !!map.get(a.code)?.isNight;
  for (const w of inp.wishes.filter((x) => x.personId === a.personId && x.date === a.date)) {
    const bad = ['X', 'F', 'LD', 'SI', 'BS', 'EXT'].includes(w.type) || (w.type === 'XD' && !night) || (w.type === 'XN' && night) || (w.type === 'WD' && night) || (w.type === 'WN' && !night);
    if (bad) against.push(`${name.get(a.personId)} ${a.date} ${a.code} proti želji ${w.type} (${w.priority})`);
  }
}
const granted = inp.wishes.filter((w) => (w.type === 'WD' || w.type === 'WN')).map((w) => { const a = assignments.find((x) => x.personId === w.personId && x.date === w.date); return `${name.get(w.personId)} ${w.date} ${w.type}: ${a ? a.code : 'ni'}`; });
const report = {
  month, people: people.length, entries: assignments.length, shifts: assignments.filter((a) => isShift(a.code)).length,
  gaps: res.gaps, asked, against, granted,
  load: res.load.map((l) => ({ name: name.get(l.personId), ...l, basis: aims.find((t) => t.personId === l.personId)?.basis, balance: personMonthStats(seed.persons.find((p) => p.id === l.personId)!, month, assignments.filter((a) => a.personId === l.personId), types, seed.holidays).balance, shifts: assignments.filter((a) => a.personId === l.personId && isShift(a.code)).length, nights: assignments.filter((a) => a.personId === l.personId && map.get(a.code)?.isNight).length })),
  flags: inp.flags,
};
writeFileSync('private/overlay.json', JSON.stringify({ replace: ['payslips'], tables: { wishes: inp.wishes, wishSubmissions: inp.submissions, versions: [version], assignments, payslips } }));
// The part Klemen allowed on the hosted app (22. 12. 2026): wishes, the draft schedule and the payslip amounts (no PDFs).
writeFileSync('src/data/real-2027-02.json', JSON.stringify({ wishes: inp.wishes, wishSubmissions: inp.submissions, versions: [version], assignments, payslips: payslips.map(({ fileName: _n, ...p }) => p) }));
writeFileSync('private/report.json', JSON.stringify(report, null, 1));
console.log(`${month}: ${people.length} oseb, ${report.shifts} izmen, ${res.gaps.length} lukenj, ${against.length} proti željam, ${payslips.length} plačilnih list`);
