// Creates the sign-ins of the real employees on a running installation and writes the welcome cards.
//   ADMIN_EMAIL=… ADMIN_PASSWORD=… npx tsx scripts/provision-accounts.ts --emails emaili.csv --out ./kartice [--base URL] [--skip id,id] [--apply]
// Without --apply nothing is changed: the script only prints what it would do.
// The CSV (columns personId,…,email) and the output folder hold real addresses and passwords: keep them OUTSIDE the repository.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { welcomeCard, groupCard, cardText } from './welcome-card';

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const APPLY = process.argv.includes('--apply');
const BASE = (arg('base') ?? 'https://urnik-uc.netlify.app').replace(/\/$/, '');
const OUT = arg('out');
const EMAILS = arg('emails');
const SKIP = new Set((arg('skip') ?? '').split(',').filter(Boolean));
if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in the environment.');
if (APPLY && !OUT) throw new Error('--apply needs --out <folder>: the passwords are shown only once.');

let cookie = '';
async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${(data as { error?: string }).error ?? res.status}`);
  return data as T;
}

/** Minimal CSV reader for the quoted file written by the e-mail matching step. */
function readCsv(file: string): Record<string, string>[] {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  const cells = (l: string) => [...l.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].map((m) => m[2] ?? m[1]).slice(0, -1);
  const head = cells(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(cells(l).map((v, i) => [head[i], v.trim()])));
}

type Row = Record<string, any>;
await api('/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
const state = await api<{ me: { personId: string; accountId: string }; tables: { persons: Row[]; accounts: Row[] } }>('/state');
const known = new Map<string, string>();
for (const r of EMAILS ? readCsv(EMAILS) : []) if (r.email) known.set(r.personId, r.email.toLowerCase());

const accountOf = new Map(state.tables.accounts.map((a) => [a.personId, a]));
const targets = state.tables.persons.filter((p) => p.category === 'specialist' || p.category === 'specializant');
const plan: { person: Row; account: Row; email: string; placeholder: boolean; skip?: string }[] = [];
const used = new Map<string, string>();
for (const person of targets) {
  const account = accountOf.get(person.id);
  if (!account) continue;
  const email = known.get(person.id) ?? `${person.id}@ukc.invalid`;
  const placeholder = !known.has(person.id);
  let skip: string | undefined;
  if (SKIP.has(person.id)) skip = 'izpuščena (--skip)';
  else if (account.id === state.me.accountId) skip = 'tvoj račun (administrator): geslo si nastavi v Profilu';
  else if (/\.test$/.test(String(account.email))) skip = 'demo prijava (jo odstranimo na koncu)';
  else if (used.has(email)) skip = `e-naslov ${email} je že pri ${used.get(email)}`;
  used.set(email, person.displayName);
  plan.push({ person, account, email, placeholder, skip });
}
console.log(`${plan.length} oseb, ${plan.filter((p) => !p.skip).length} računov za ustvariti, ${plan.filter((p) => !p.skip && p.placeholder).length} z začasnim (placeholder) e-naslovom`);
for (const p of plan) console.log(`${p.skip ? 'PRESKOČI' : p.placeholder ? 'placeholder' : 'e-naslov  '}  ${p.person.displayName}${p.skip ? `  (${p.skip})` : ''}`);
if (!APPLY) { console.log('\nSuho zagnano: nič ni spremenjeno. Dodaj --apply za ustvarjanje.'); process.exit(0); }

mkdirSync(OUT!, { recursive: true });
const done: { name: string; email: string; password: string; placeholder: boolean }[] = [];
for (const p of plan) {
  if (p.skip) continue;
  if (String(p.account.email).toLowerCase() !== p.email) {
    await api('/mutate', { ops: [{ table: 'accounts', upsert: [{ ...p.account, email: p.email }] }, { table: 'persons', upsert: [{ ...p.person, email: p.email }] }] });
  }
  const { password } = await api<{ email: string; password: string }>('/temp-password', { accountId: p.account.id });
  done.push({ name: p.person.displayName, email: p.email, password, placeholder: p.placeholder });
}
const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
writeFileSync(`${OUT}/gesla.csv`, ['ime,prijavno_ime,zacasno_geslo,e-naslov_ob_prvi_prijavi', ...done.map((d) => [d.name, d.email, d.password, d.placeholder ? 'vpiše sam' : 'že vpisan'].map(q).join(','))].join('\n'));
writeFileSync(`${OUT}/sporocila.txt`, done.map((d) => `=== ${d.name} ===\n${cardText(d, BASE)}\n`).join('\n'));
for (const d of done) writeFileSync(`${OUT}/kartica-${d.email.replace(/[^a-z0-9]+/gi, '-')}.html`, welcomeCard(d, BASE));
writeFileSync(`${OUT}/kartica-skupna-viber.html`, groupCard(BASE));
console.log(`\nUstvarjeno ${done.length} računov. Datoteke v ${OUT}`);
