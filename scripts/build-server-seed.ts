// Writes server/seed.generated.json: the anonymised demo data the server starts with, plus four test sign-ins.
// Run: npx tsx scripts/build-server-seed.ts   (tsx has no Vite mode, so the anonymised seed is used)
import feb from '../src/data/real-2027-02.json';
import { readFileSync, writeFileSync } from 'node:fs';
import '../src/data/db';
import { buildDemoSeed, USE_REAL_DATA } from '../src/data/seed';
import { extraDemoRows } from '../src/data/seed-mvp';

import { buildRealSeed, REAL_ADMIN_ID, REAL_EMPLOYEE_ID } from '../src/data/seed-real';

export const DEMO_PASSWORD = 'Urnik-demo-2027';
/** Klemen's decision of 22. 12. 2026: the hosted demo shows the real EzB schedules with real names, and has two
 *  sign-ins (the person who prepares the schedule, one employee). Set by netlify.toml; tests use the anonymised seed. */
const REAL = process.env.UC_REAL_NAMES === '1';
if (REAL) {
  const r = buildRealSeed() as unknown as Record<string, any[]>;
  // No invented events about real people and no demo payslips; the amounts Klemen allowed come from real-2027-02.json.
  r.payslips = [];
  // Nobody has a real address or phone here; the placeholder is not shown to colleagues.
  for (const p of r.persons) { p.email = `${p.id}@demo.invalid`; p.shareContact = false; }
  const users = [];
  for (const a of r.accounts) {
    const login = a.personId === REAL_ADMIN_ID ? 'admin@urnik-uc.test' : a.personId === REAL_EMPLOYEE_ID ? 'specialist@urnik-uc.test' : null;
    a.email = login ?? `${a.personId}@demo.invalid`;
    if (login) { r.persons.find((p) => p.id === a.personId)!.email = login; users.push({ accountId: a.id, email: login, password: DEMO_PASSWORD }); }
  }
  if (users.length !== 2) throw new Error('Both demo sign-ins must exist in the real data.');
  earlierVersions(r);
  // February 2027 as it stands in the mailbox: wishes of the people who wrote, and the draft made from them.
  for (const [name, rows] of Object.entries(feb as Record<string, any[]>)) r[name].push(...rows);
  const text = JSON.stringify({ tables: r, users });
  if (/@(gmail|yahoo|ukc-mb|ukc)\.|ukc\.invalid/i.test(text) || /terapij|zdravstven|bolezen/i.test(JSON.stringify(feb))) throw new Error('A real e-mail address must not be in the server seed.');
  writeFileSync(new URL('../server/seed.generated.json', import.meta.url), text);
  console.log('REAL NAMES', 'persons', r.persons.length, 'accounts', r.accounts.length, 'assignments', r.assignments.length, 'bytes', text.length);
  process.exit(0);
}

/** Two months get an earlier published version, so "Prejšnje različice" in Uradni urnik has something to show:
 *  the first publication, then a correction a few days later (two colleagues swapped a shift). */
function earlierVersions(t: Record<string, any[]>) {
  for (const [month, corrected] of [['2026-11', '2026-11-06T09:00:00.000Z'], ['2026-12', '2026-12-04T09:00:00.000Z']]) {
    const cur = t.versions.find((v) => v.unit === 'EZB' && v.month === month && v.status === 'published');
    if (!cur) continue;
    const first = { ...cur, id: `${cur.id}_first`, number: 1 };
    const rows = t.assignments.filter((a) => a.versionId === cur.id).map((a) => ({ ...a, id: `${a.id}_first`, versionId: first.id }));
    const shifts = rows.filter((a) => a.date > `${month}-10` && /^B[DN]/.test(a.code));
    const one = shifts[0], other = shifts.find((a) => a.date === one?.date && a.code !== one.code);
    if (one && other) [one.personId, other.personId] = [other.personId, one.personId];
    cur.number = 2; cur.publishedAt = corrected;
    t.versions.push(first); t.assignments.push(...rows);
  }
}

if (USE_REAL_DATA) throw new Error('The server seed must be built from anonymised data.');
const t = buildDemoSeed() as unknown as Record<string, any[]>;
const spz = t.persons.find((p) => p.category === 'specializant')!.id as string;
const LOGINS: [personId: string, email: string, roles: string[], editorOf: string[]][] = [
  ['SPEC01', 'admin@urnik-uc.test', ['superadmin', 'employee'], []],
  ['SPEC03', 'vodja@urnik-uc.test', ['unit_editor', 'employee'], ['EZB', 'EZP', 'MK', 'POD', 'PRIP']],
  ['SPEC02', 'specialist@urnik-uc.test', ['employee'], []],
  [spz, 'specializant@urnik-uc.test', ['employee'], []],
];
const users = [];
for (const [personId, email, roles, editorOf] of LOGINS) {
  const acc = t.accounts.find((a) => a.personId === personId);
  if (!acc) throw new Error(`No account for ${personId}`);
  Object.assign(acc, { email, roles, editorOf, status: 'active' });
  Object.assign(t.persons.find((p) => p.id === personId)!, { email });
  users.push({ accountId: acc.id, email, password: DEMO_PASSWORD });
}
// Organigram of the demo: head, deputy, the person who prepares the schedule.
for (const [id, orgRole] of [['PRED01', 'head'], ['SPEC04', 'deputy'], ['SPEC01', 'scheduler']] as const) { const p = t.persons.find((x) => x.id === id); if (p) p.orgRole = orgRole; }
// Nobody else is an administrator in the hosted demo.
for (const a of t.accounts) if (!LOGINS.some(([id]) => id === a.personId)) a.roles = a.roles.filter((r: string) => r !== 'superadmin');
for (const [k, rows] of Object.entries(extraDemoRows(t, { admin: 'SPEC01', specialist: 'SPEC02', specializant: spz }))) t[k] = [...(t[k] ?? []), ...rows];
// ---- History: the whole year 2026 from the real EzB schedules, under pseudonyms. ----
// Real people are matched to the demo people by their identical rows in the two months the demo already has
// (December 2026, January 2027); everybody else gets a new pseudonym. No real name or id is written anywhere.
{
  const real = JSON.parse(readFileSync(new URL('../src/data/real-uc.json', import.meta.url), 'utf8')) as { persons: { id: string; displayName: string; category: string }[]; months: Record<string, Record<string, Record<string, string>>> };
  const sig = (m: Record<string, string>) => Object.entries(m).map(([d, c]) => `${Number(d)}:${c}`).sort().join('|');
  const alias = new Map<string, string>();
  for (const [month, versionId] of [['2027-01', 'ver_EZB_2027-01_1'], ['2026-12', 'ver_EZB_2026-12_1']] as const) {
    const demo = new Map<string, Record<string, string>>();
    for (const a of t.assignments) if (a.versionId === versionId) (demo.get(a.personId) ?? demo.set(a.personId, {}).get(a.personId)!)[String(Number(a.date.slice(8)))] = a.code;
    const bySig = new Map([...demo].map(([id, m]) => [sig(m), id]));
    for (const [rid, m] of Object.entries(real.months[month] ?? {})) {
      const hit = Object.keys(m).length ? bySig.get(sig(m)) : undefined;
      if (hit && !alias.has(rid) && ![...alias.values()].includes(hit)) alias.set(rid, hit);
    }
  }
  const LABEL: Record<string, [prefix: string, first: string, category: string]> = { specialist: ['SPECX', 'Specialist', 'specialist'], specializant: ['SPZX', 'Specializant', 'specializant'], guest: ['GOSTX', 'Gostujoči', 'rotating_specializant'] };
  const counters: Record<string, number> = {};
  const known = new Set(t.shiftTypes.map((s) => s.code));
  for (const month of Object.keys(real.months).filter((m) => m < '2026-12').sort()) {
    const versionId = `ver_EZB_${month}_1`;
    const [y, mo] = month.split('-').map(Number);
    const before = new Date(Date.UTC(y, mo - 2, 22, 10)).toISOString();
    t.versions.push({ id: versionId, month, unit: 'EZB', status: 'published', number: 1, createdBy: 'SPEC01', createdAt: before, publishedAt: before });
    t.periods.push({ id: month, month, wishDeadline: new Date(Date.UTC(y, mo - 2, 15)).toISOString().slice(0, 10), status: 'published' });
    for (const [rid, days] of Object.entries(real.months[month])) {
      if (!Object.keys(days).length) continue;
      if (!alias.has(rid)) {
        const [prefix, first, category] = LABEL[real.persons.find((p) => p.id === rid)?.category ?? 'guest'] ?? LABEL.guest;
        const n = (counters[prefix] = (counters[prefix] ?? 0) + 1);
        const id = `${prefix}${String(n).padStart(2, '0')}`;
        const last = `${String(n).padStart(2, '0')} (2026)`;
        // Somebody who worked here during 2026 and is not in the current roster: kept for history, no account.
        t.persons.push({ id, firstName: first, lastName: last, displayName: `${first} ${last}`, email: `${id.toLowerCase()}@demo.invalid`, category, employmentPct: 100, units: ['EZB'], independent: category === 'specialist', active: false });
        alias.set(rid, id);
      }
      for (const [d, code] of Object.entries(days)) {
        if (!known.has(code)) continue;
        t.assignments.push({ id: `as_${alias.get(rid)}_${month}_${d}`, versionId, personId: alias.get(rid), date: `${month}-${String(d).padStart(2, '0')}`, code, source: 'import' });
      }
    }
  }
  t.periods.sort((a, b) => a.month.localeCompare(b.month));
  earlierVersions(t);
  // Leak check against every real id and name.
  const out = JSON.stringify(t).toLowerCase();
  for (const p of real.persons) for (const needle of [p.id, p.displayName]) if (needle && needle.length > 5 && out.includes(needle.toLowerCase())) throw new Error('Real person leaked into the server seed.');
  console.log('history months', Object.keys(real.months).filter((m) => m < '2026-12').length, 'matched people', alias.size, 'new pseudonyms', Object.values(counters).reduce((a, b) => a + b, 0));
}
const text = JSON.stringify({ tables: t, users });
const leak = text.match(/.{60}(ukc\.invalid|golc_|stojnic|kresnik|omerovi).{40}/i); if (leak) throw new Error('Real data leaked into the server seed: ' + leak[0]);
writeFileSync(new URL('../server/seed.generated.json', import.meta.url), text);
console.log('persons', t.persons.length, 'accounts', t.accounts.length, 'assignments', t.assignments.length, 'bytes', text.length, 'specializant', spz);
console.log(Object.entries(t).map(([k, v]) => `${k}:${v.length}`).join(' '));
