/* Adds a heavy "everything open at once" load to src/data/sim-state.json (anonymised demo data only).
   Run: npx tsx sim/heavy.ts   (idempotent: rows with id prefix "hv_" are replaced) */
import fs from 'node:fs';
const FILE = 'src/data/sim-state.json';
const st = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const T = st.tables;
for (const k of Object.keys(T)) if (Array.isArray(T[k])) T[k] = T[k].filter((r: any) => !String(r.id ?? '').startsWith('hv_'));

type A = { id: string; versionId: string; personId: string; date: string; code: string };
const VER_JAN = 'ver_EZB_2027-01_1', VER_DEC = 'ver_EZB_2026-12_1';
const asg: A[] = T.assignments;
const work = (v: string, d: string) => asg.filter((a) => a.versionId === v && a.date === d && /^(BD|BN|PA|PD|PN)/.test(a.code));
const people = (T.persons as any[]).filter((p) => /^SPEC\d+$/.test(p.id)).map((p) => p.id as string);
const mk = (n: number) => `2027-01-${String(n).padStart(2, '0')}`;
const now = '2026-12-24T12:00:00.000Z';
let n = 0; const id = (p: string) => `hv_${p}_${++n}`;

// 1) Open swaps: 9 waiting for the scheduler, 6 waiting for the counterpart. Pairs are real shift owners.
const days = [4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 18, 19, 20, 21, 25];
const swaps: any[] = [];
days.forEach((dn, i) => {
  const a = work(VER_JAN, mk(dn)).filter((x) => /^SPEC/.test(x.personId));
  const b = work(VER_JAN, mk(dn + 2 > 31 ? 28 : dn + 2)).filter((x) => /^SPEC/.test(x.personId));
  if (!a.length || !b.length) return;
  const x = a[i % a.length], y = b[(i * 3) % b.length];
  if (x.personId === y.personId) return;
  swaps.push({ id: id('swp'), type: i % 5 === 4 ? 'market' : 'swap', requesterId: x.personId, fromDate: x.date, fromCode: x.code,
    counterpartId: y.personId, toDate: y.date, toCode: y.code, status: i < 9 ? 'waiting_admin' : 'waiting_counterpart',
    note: ['Družinska obveznost.', 'Pregled pri zdravniku.', 'Prosim za pomoč, hvala.', 'Poroka v družini.'][i % 4], createdAt: now,
    checkNote: i < 9 && i % 2 === 0 ? 'Opozorilo: po zamenjavi ni 11 h počitka.' : undefined });
});
T.swaps.push(...swaps);

// 2) Sick reports right before shifts (today/tomorrow, Dec 2026) + open shifts without a replacement.
const sickDays = ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
const sick: any[] = [], open: any[] = [];
sickDays.forEach((d, i) => {
  const rows = work(VER_DEC, d).filter((x) => /^SPEC/.test(x.personId)).slice(i, i + 2);
  rows.forEach((r) => {
    sick.push({ id: id('sick'), personId: r.personId, reportedBy: r.personId, from: d, to: d, shifts: [{ date: d, code: r.code }], status: 'reported', createdAt: now });
  });
});
T.sickReports.push(...sick);
for (const d of ['2026-12-28', '2026-12-29', '2027-01-02', '2027-01-03', '2027-01-09']) {
  const r = work(d.startsWith('2027') ? VER_JAN : VER_DEC, d).filter((x) => /^(BD|BN)/.test(x.code))[0];
  if (r) open.push({ id: id('open'), versionId: r.versionId, date: d, code: r.code, fromPersonId: r.personId, reason: 'sick', status: 'open', offeredTo: [], createdAt: now });
}
T.openShifts.push(...open);

// 3) Late / conflicting wishes and pending requests (Feb 2027).
const reqs: any[] = [];
const kinds: [string, string, string, string][] = [
  ['leave', '2027-02-08', '2027-02-12', 'Zimske počitnice otrok.'], ['leave', '2027-02-22', '2027-02-26', 'Družinsko potovanje.'],
  ['shift_wish', '2027-02-14', '2027-02-14', 'Prosim za nočno.'], ['unavailable', '2027-02-05', '2027-02-06', 'Ne morem po roku.'],
  ['education', '2027-02-17', '2027-02-18', 'Tečaj ATLS.'], ['childcare', '2027-02-10', '2027-02-10', 'Bolan otrok.'],
  ['leave', '2027-02-01', '2027-02-05', 'Prošnja po roku.'], ['other', '2027-02-20', '2027-02-20', 'Prosim za pogovor o urniku.'],
];
kinds.forEach(([type, from, to, description], i) => reqs.push({ id: id('req'), personId: people[(i * 4 + 3) % people.length], type, from, to,
  description, status: i % 3 === 2 ? 'in_review' : 'submitted', shiftCode: type === 'shift_wish' ? 'BN1' : undefined, createdAt: now, submittedAt: now, updatedAt: now }));
T.requests.push(...reqs);
const wishes: any[] = [];
for (let i = 0; i < 24; i++) {
  const p = people[(i * 2 + 1) % people.length], d = `2027-02-${String(3 + (i % 20)).padStart(2, '0')}`;
  wishes.push({ id: id('w'), personId: p, date: d, type: i % 3 === 0 ? 'WN' : i % 3 === 1 ? 'X' : 'WD', priority: 'must' });
}
T.wishes.push(...wishes);

// 4) Unread notifications and messages for the scheduler (SPEC01).
const msgs = ['Dragana, ali lahko prevzamem vikend?', 'Zbolela sem, ne morem priti.', 'Prosim za pogovor o urniku.', 'Menjava še ni potrjena!', 'Kdaj bo objavljen februar?', 'Ne morem jutri, otrok je bolan.'];
msgs.forEach((t, i) => T.messages.push({ id: id('msg'), fromId: people[(i * 5 + 4) % people.length], toId: 'SPEC01', text: t, createdAt: now }));
for (const s of swaps.filter((s) => s.status === 'waiting_admin')) T.notifications.push({ id: id('ntf'), personId: 'SPEC01', kind: 'swap_waiting_admin', text: `Nova menjava čaka na odločitev (${s.fromDate}).`, read: false, createdAt: now, link: 'menjave' });
for (const s of sick) T.notifications.push({ id: id('ntf'), personId: 'SPEC01', kind: 'sick_reported', text: `Bolniška prijava za ${s.from}.`, read: false, createdAt: now, link: 'menjave' });

fs.writeFileSync(FILE, JSON.stringify(st));
console.log({ swaps: swaps.length, sick: sick.length, open: open.length, reqs: reqs.length, wishes: wishes.length, msgs: msgs.length });

// 5) Rest violations in the published January schedule: night followed by a day shift.
{
  const st2 = JSON.parse(fs.readFileSync(FILE, 'utf8')); const A2: any[] = st2.tables.assignments;
  A2.splice(0, A2.length, ...A2.filter((a) => !String(a.id).startsWith('hv_')));
  let c = 0;
  for (const dn of [6, 13, 20, 27]) {
    const night = A2.find((a) => a.versionId === VER_JAN && a.date === mk(dn) && /^BN/.test(a.code) && /^SPEC/.test(a.personId));
    if (!night) continue;
    const next = mk(dn + 1);
    const ex = A2.findIndex((a) => a.versionId === VER_JAN && a.date === next && a.personId === night.personId);
    const row = { id: `hv_as_${++c}`, versionId: VER_JAN, personId: night.personId, date: next, code: 'BD1', source: 'manual' };
    if (ex >= 0) A2[ex] = { ...row, id: A2[ex].id }; else A2.push(row);
  }
  fs.writeFileSync(FILE, JSON.stringify(st2)); console.log('rest violations', c);
}
