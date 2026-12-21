// Writes server/seed.generated.json: the anonymised demo data the server starts with, plus four test sign-ins.
// Run: npx tsx scripts/build-server-seed.ts   (tsx has no Vite mode, so the anonymised seed is used)
import { writeFileSync } from 'node:fs';
import '../src/data/db';
import { buildDemoSeed, USE_REAL_DATA } from '../src/data/seed';
import { extraDemoRows } from '../src/data/seed-mvp';

if (USE_REAL_DATA) throw new Error('The server seed must be built from anonymised data.');
const t = buildDemoSeed() as unknown as Record<string, any[]>;
export const DEMO_PASSWORD = 'Urnik-demo-2027';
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
// Nobody else is an administrator in the hosted demo.
for (const a of t.accounts) if (!LOGINS.some(([id]) => id === a.personId)) a.roles = a.roles.filter((r: string) => r !== 'superadmin');
for (const [k, rows] of Object.entries(extraDemoRows(t, { admin: 'SPEC01', specialist: 'SPEC02', specializant: spz }))) t[k] = [...(t[k] ?? []), ...rows];
const text = JSON.stringify({ tables: t, users });
const leak = text.match(/.{60}(ukc\.invalid|golc_|stojnic|kresnik|omerovi).{40}/i); if (leak) throw new Error('Real data leaked into the server seed: ' + leak[0]);
writeFileSync(new URL('../server/seed.generated.json', import.meta.url), text);
console.log('persons', t.persons.length, 'accounts', t.accounts.length, 'assignments', t.assignments.length, 'bytes', text.length, 'specializant', spz);
console.log(Object.entries(t).map(([k, v]) => `${k}:${v.length}`).join(' '));
