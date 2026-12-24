// The whole API as one function: Request in, Response out. Runs unchanged in the local Node server,
// in tests and as a Netlify Function. Passwords are scrypt hashes, sessions are random tokens in an
// HttpOnly cookie (only their SHA-256 is stored), every read and write goes through server/policy.ts.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Forbidden, guard, readable, type Me, type Tables } from './policy';
import { update, Busy, type Store } from './store';
import type { SheetsGateway } from './googleDrive';
import { BOARDS, boardPersons, diffAssignments, diffPersons, latestPublished } from '../src/domain/schedule';
import { dueVersions, publishNotificationText } from '../src/domain/publishShare';
import { formatMonth } from '../src/domain/dates';
import { today as clockToday } from '../src/domain/clock';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
type Row = Record<string, any>;
/** `epoch` grows with every password change; sessions made before it stop working. */
/** `mustChange`: the password was set by the administrator; the person must replace it before anything else opens. */
interface User { accountId: string; email: string; pass: string | null; createdAt: string; epoch?: number; mustChange?: boolean }
interface Session { accountId: string; exp: number; epoch?: number }
export interface SeedData { tables: Tables; users: { accountId: string; email: string; password: string }[] }
export interface Mail { to: string; subject: string; text: string }
export interface Env {
  seed?: () => SeedData; secure?: boolean; now?: () => number;
  /** Optional e-mail delivery of new notifications (set by the host when a mail key is configured). */
  mail?: (batch: Mail[]) => Promise<void>;
  /** Public address of the app, for links in e-mails. */
  origin?: string;
  /** Optional Web Push delivery of new notifications. */
  push?: PushGateway;
  /** false = real use: no demo people or demo accounts are created, only code lists and the first administrator. */
  demo?: boolean;
  /** First administrator for real use; both values come from the host's settings, never from the source code. */
  firstAdmin?: { email: string; password: string };
  /** Address of the caller as the host reports it (for throttling). */
  clientIp?: (req: Request) => string | null;
  /** Optional Google Sheets export (service account in the host's settings). */
  sheets?: SheetsGateway;
}
export interface PushSubscriptionData { endpoint: string; keys: { p256dh: string; auth: string } }
export interface PushGateway {
  publicKey(store: Store): Promise<string>;
  /** Sends to every subscription; returns the endpoints that no longer exist. */
  send(store: Store, subs: PushSubscriptionData[], payload: string): Promise<string[]>;
}
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
const MAX_DEVICES = 6;

function validSubscription(x: unknown): PushSubscriptionData | null {
  const s = x as PushSubscriptionData | null;
  if (!s || typeof s.endpoint !== 'string' || s.endpoint.length > 1000 || typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string') return null;
  if (s.keys.p256dh.length > 200 || s.keys.auth.length > 100) return null;
  try {
    const u = new URL(s.endpoint);
    // Only the browsers' push services: the server never calls an address a client made up.
    if (u.protocol !== 'https:' || !PUSH_HOSTS.test(u.hostname)) return null;
  } catch { return null; }
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

async function pushRoutes(req: Request, path: string, store: Store, me: Me, env: Env): Promise<Response | null> {
  if (!path.startsWith('/push-')) return null;
  if (!env.push) return fail(404, 'Potisna obvestila na tem strežniku niso vklopljena.');
  const key = `push:${me.accountId}`;
  if (req.method === 'GET' && path === '/push-key') {
    const mine = (await store.get<PushSubscriptionData[]>(key))?.value ?? [];
    return json(200, { key: await env.push.publicKey(store), endpoints: mine.map((s) => s.endpoint) });
  }
  if (req.method !== 'POST') return fail(404, 'Ni take poti.');
  const b = await body(req);
  if (path === '/push-subscribe') {
    const sub = validSubscription(b.subscription);
    if (!sub) return fail(400, 'Naprava je poslala neveljavno prijavo na obvestila.');
    // A device belongs to one account at a time (shared ward computer): the previous owner stops receiving there.
    const idx = `pushdev:${sha(sub.endpoint)}`;
    const owner = await store.get<string>(idx);
    if (owner && owner.value !== me.accountId) await update<PushSubscriptionData[]>(store, `push:${owner.value}`, [], (l) => l.filter((s) => s.endpoint !== sub.endpoint));
    await store.set(idx, me.accountId);
    await update<PushSubscriptionData[]>(store, key, [], (l) => [...l.filter((s) => s.endpoint !== sub.endpoint), sub].slice(-MAX_DEVICES));
    return json(200, { ok: true });
  }
  if (path === '/push-unsubscribe') {
    await update<PushSubscriptionData[]>(store, key, [], (l) => l.filter((s) => s.endpoint !== b.endpoint));
    return json(200, { ok: true });
  }
  if (path === '/push-test') {
    const subs = (await store.get<PushSubscriptionData[]>(key))?.value ?? [];
    if (!subs.length) return fail(400, 'Na tej napravi potisna obvestila še niso vklopljena.');
    const gone = await env.push.send(store, subs, JSON.stringify({ title: 'Urnik UC', body: 'Testno obvestilo: potisna obvestila delujejo.', url: '/#obvestila' }));
    if (gone.length) await update<PushSubscriptionData[]>(store, key, [], (l) => l.filter((s) => !gone.includes(s.endpoint)));
    return json(200, { sent: subs.length - gone.length });
  }
  return fail(404, 'Ni take poti.');
}

/** New notifications also go to the person's devices. Failures never block the change. */
async function pushNotifications(store: Store, put: Map<string, Row> | undefined, before: Record<string, Row[]>, env: Env) {
  if (!env.push || !put?.size) return;
  const known = new Set(before.notifications.map((n) => n.id));
  const accountOf = new Map(before.accounts.filter((a) => a.status === 'active').map((a) => [a.personId as string, a.id as string]));
  const perAccount = new Map<string, Row[]>();
  for (const n of put.values()) {
    const acc = accountOf.get(n.personId as string);
    if (known.has(n.id) || !acc) continue;
    perAccount.set(acc, [...(perAccount.get(acc) ?? []), n]);
  }
  try {
    await Promise.all([...perAccount].map(async ([acc, list]) => {
      const subs = (await store.get<PushSubscriptionData[]>(`push:${acc}`))?.value ?? [];
      if (!subs.length) return;
      const first = list[0];
      const link = typeof first.link === 'string' && /^[a-z-]+$/.test(first.link) ? first.link : 'obvestila';
      const bodyText = list.length === 1 ? String(first.text ?? '').slice(0, 240) : `${list.length} novih obvestil. ${String(first.text ?? '').slice(0, 160)}`;
      const gone = await env.push!.send(store, subs, JSON.stringify({ title: 'Urnik UC', body: bodyText, url: `/#${list.length === 1 ? link : 'obvestila'}` }));
      if (gone.length) await update<PushSubscriptionData[]>(store, `push:${acc}`, [], (l) => l.filter((s) => !gone.includes(s.endpoint)));
    }));
  } catch (e) { console.error('push delivery failed', e instanceof Error ? e.message : e); }
}

const COOKIE = 'uc_session';
const DAY = 86400_000;
const TABLE_NAMES = ['units', 'persons', 'accounts', 'shiftTypes', 'coverageRules', 'holidays', 'periods', 'wishes', 'standingWishes', 'wishSubmissions', 'versions', 'assignments', 'absences', 'swaps', 'notifications', 'audit', 'posts', 'openShifts', 'sickReports', 'payslips', 'requests', 'timeAdjustments', 'payRates', 'monthConfirmations', 'scheduleChat', 'messages'];
const CATEGORIES = ['specialist', 'specializant', 'rotating_specializant', 'sekundarij', 'pripravnik', 'guest'];
const UNITS = ['EZB', 'EZP', 'MK', 'POD', 'PRIP'];

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
/** Storage stayed contended through every retry: the client is told to try again shortly (not a fault). */
const busy = () => new Response(JSON.stringify({ error: 'Strežnik je trenutno zaseden. Poskusi znova čez trenutek.' }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8', 'retry-after': '2' } });
const fail = (status: number, error: string, extra: Row = {}) => json(status, { error, ...extra });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const newId = (p: string) => `${p}_${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
const normEmail = (s: unknown) => String(s ?? '').trim().toLowerCase();
const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 200;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
async function checkPassword(pw: string, stored: string | null): Promise<boolean> {
  const [, saltHex, hashHex] = (stored ?? 'scrypt$00$00').split('$');
  const got = await scrypt(pw, Buffer.from(saltHex, 'hex'), 64);
  const want = Buffer.from(hashHex, 'hex');
  return !!stored && want.length === got.length && timingSafeEqual(got, want);
}
export function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== 'string' || pw.length < 8) return 'Geslo naj ima vsaj 8 znakov.';
  if (pw.length > 200) return 'Geslo je predolgo.';
  if (!/[A-Za-zČŠŽčšž]/.test(pw) || !/\d/.test(pw)) return 'Geslo naj vsebuje vsaj eno črko in eno številko.';
  return null;
}

const tkey = (name: string) => `tbl:${name}`;
async function loadTables(store: Store, names = TABLE_NAMES): Promise<Tables> {
  const got = await Promise.all(names.map((n) => store.get<Row[]>(tkey(n))));
  return Object.fromEntries(names.map((n, i) => [n, got[i]?.value ?? []]));
}
const bumpRev = (store: Store) => store.set('rev', `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`);

/** Code lists a real installation starts with; everything about people stays empty. */
const CODE_TABLES = ['units', 'shiftTypes', 'coverageRules', 'holidays', 'posts', 'payRates'];

async function ensureSeed(store: Store, env: Env) {
  const meta = await store.get<{ state?: string }>('meta');
  if (meta && meta.value.state !== 'seeding') return;
  // `meta` says "seeding" until everything is written, so an interrupted first start is repeated, not left half done.
  if (!meta && !(await store.set('meta', { state: 'seeding', startedAt: new Date().toISOString() }, null))) return;
  const seed = env.seed?.();
  if (seed) {
    const demo = env.demo !== false;
    const now = new Date().toISOString();
    const users: User[] = [];
    const tables: Tables = demo ? seed.tables : Object.fromEntries(Object.entries(seed.tables).map(([n, rows]) => [n, CODE_TABLES.includes(n) ? rows : []]));
    if (demo) {
      for (const u of seed.users) users.push({ accountId: u.accountId, email: normEmail(u.email), pass: await hashPassword(u.password), createdAt: now });
    } else if (env.firstAdmin && validEmail(normEmail(env.firstAdmin.email)) && !passwordProblem(env.firstAdmin.password)) {
      const email = normEmail(env.firstAdmin.email);
      tables.persons = [{ id: 'P_ADMIN', firstName: 'Administrator', lastName: 'urnika', displayName: 'Administrator urnika', email, category: 'specialist', employmentPct: 100, units: [], independent: true, active: true }];
      tables.accounts = [{ id: 'acc_ADMIN', personId: 'P_ADMIN', email, status: 'active', roles: ['superadmin'], editorOf: [], createdAt: now }];
      users.push({ accountId: 'acc_ADMIN', email, pass: await hashPassword(env.firstAdmin.password), createdAt: now });
    }
    for (const [name, rows] of Object.entries(tables)) await store.set(tkey(name), rows);
    if (!(await store.get('users'))) await store.set('users', users, null);
    await bumpRev(store);
  }
  await store.set('meta', { state: 'done', seededAt: new Date().toISOString(), demo: env.demo !== false });
}

function cookieOf(req: Request): string | null {
  const m = (req.headers.get('cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}
function setCookie(token: string, maxAge: number | null, env: Env): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${env.secure ? '; Secure' : ''}${maxAge === null ? '' : `; Max-Age=${maxAge}`}`;
}

async function currentUser(req: Request, store: Store, env: Env): Promise<{ me: Me; account: Row; person: Row; mustChange: boolean } | null> {
  const token = cookieOf(req);
  if (!token) return null;
  const s = await store.get<Session>(`sess:${sha(token)}`);
  if (!s || s.value.exp < (env.now?.() ?? Date.now())) return null;
  const t = await loadTables(store, ['accounts', 'persons']);
  const account = t.accounts.find((a) => a.id === s.value.accountId);
  if (!account || account.status !== 'active') return null;
  // A password change or reset ends every other session of the account.
  const user = ((await store.get<User[]>('users'))?.value ?? []).find((u) => u.accountId === account.id);
  if ((s.value.epoch ?? 0) !== (user?.epoch ?? 0)) return null;
  const person = t.persons.find((p) => p.id === account.personId);
  if (!person) return null;
  return { me: { personId: person.id, accountId: account.id, roles: account.roles ?? [], editorOf: account.editorOf ?? [] }, account, person, mustChange: !!user?.mustChange };
}

class TooBig extends Error {}
async function body(req: Request): Promise<Row> {
  if (!(req.headers.get('content-type') ?? '').includes('application/json')) throw new Forbidden('Pričakovan je JSON.');
  if (Number(req.headers.get('content-length') ?? 0) > 6_000_000) throw new TooBig();
  const text = await req.text();
  if (text.length > 6_000_000) throw new TooBig();
  const v = JSON.parse(text || '{}');
  if (!v || typeof v !== 'object') throw new Forbidden('Neveljavna zahteva.');
  return v as Row;
}

/**
 * Wrong passwords are counted per e-mail and caller address (8 tries, then 10 minutes), so a stranger cannot lock
 * a colleague out; a much higher count per e-mail alone still stops guessing from many addresses.
 */
const failKeys = (email: string, ip: string | null): [string, number][] => [[`fail:${sha(`${email}|${ip ?? '-'}`)}`, 8], [`fail:${sha(email)}`, 60]];
const LOCK_MS = 10 * 60_000;
/** Failures counted before this moment are forgiven: the owner proved who they are (password reset) or the administrator set a new password. */
const forgiven = async (store: Store, email: string) => (await store.get<number>(`unlock:${sha(email)}`))?.value ?? 0;
/** Minutes until the lock of this sign-in ends, or 0 when it is not locked. */
async function lockedFor(store: Store, email: string, ip: string | null, now: number): Promise<number> {
  const since = await forgiven(store, email);
  let until = 0;
  for (const [key, max] of failKeys(email, ip)) {
    const f = await store.get<{ n: number; until: number }>(key);
    if (f && f.value.n >= max && f.value.until > now && f.value.until - LOCK_MS >= since) until = Math.max(until, f.value.until);
  }
  return until ? Math.max(1, Math.ceil((until - now) / 60_000)) : 0;
}
async function unlockLogin(store: Store, email: string, now: number) { await store.set(`unlock:${sha(email)}`, now); }
async function noteFailure(store: Store, email: string, ip: string | null, now: number) {
  const since = await forgiven(store, email);
  for (const [key] of failKeys(email, ip)) await update(store, key, { n: 0, until: 0 }, (c) => (c.until < now || c.until - LOCK_MS < since ? { n: 1, until: now + LOCK_MS } : { n: c.n + 1, until: c.until }));
}
/** Counts an action per key in a time window; true when the limit is passed. */
async function overLimit(store: Store, key: string, max: number, windowMs: number, now: number): Promise<boolean> {
  const c = await update(store, `rate:${sha(key)}`, { n: 0, until: 0 }, (x) => (x.until < now ? { n: 1, until: now + windowMs } : { n: x.n + 1, until: x.until }));
  return c.n > max;
}

/** Mail goes only to real addresses and only when the host configured delivery and the public address. */
const canMail = (env: Env, to: string) => !!env.mail && !!env.origin && !/\.(test|invalid)$/.test(to);
async function sendMail(env: Env, m: Mail) {
  try { await env.mail!([m]); } catch (e) { console.error('mail failed', e instanceof Error ? e.message : e); }
}
const FOOT = '\n\nTo sporočilo je poslala aplikacija Urnik UC.';
async function issueToken(store: Store, prefix: 'verify' | 'reset', accountId: string, ttl: number, env: Env): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await store.set(`${prefix}:${sha(token)}`, { accountId, exp: (env.now?.() ?? Date.now()) + ttl });
  return token;
}
async function sendVerification(store: Store, env: Env, account: Row, name: string) {
  if (!canMail(env, account.email)) return;
  const token = await issueToken(store, 'verify', account.id, 3 * DAY, env);
  await sendMail(env, { to: account.email, subject: 'Urnik UC: potrdi e-naslov', text: `Pozdravljen(a) ${name},\n\nza potrditev e-naslova odpri povezavo (velja 3 dni):\n${env.origin}/?verify=${token}\n\nPo potrditvi registracijo pregleda administrator urnika; o odločitvi dobiš sporočilo.${FOOT}` });
}

/** Opens the link from the confirmation e-mail. */
async function verify(req: Request, store: Store, env: Env): Promise<Response> {
  const key = `verify:${sha(String((await body(req)).token ?? ''))}`;
  const r = await store.get<{ accountId: string; exp: number }>(key);
  if (!r || r.value.exp < (env.now?.() ?? Date.now())) return fail(400, 'Povezava ni veljavna ali je potekla. Na prijavi zahtevaj novo.');
  const at = new Date().toISOString();
  await update<Row[]>(store, tkey('accounts'), [], (l) => l.map((a) => (a.id === r.value.accountId ? { ...a, emailVerifiedAt: a.emailVerifiedAt ?? at } : a)));
  await store.delete(key);
  await bumpRev(store);
  return json(200, { ok: true });
}

/** A new confirmation link; same answer whether the account exists or not. */
async function resendVerify(req: Request, store: Store, env: Env): Promise<Response> {
  const email = normEmail((await body(req)).email);
  if (await overLimit(store, `ver|${email}`, 3, 3600_000, env.now?.() ?? Date.now())) return fail(429, 'Preveč zahtev. Poskusi znova čez eno uro.');
  const account = ((await store.get<Row[]>(tkey('accounts')))?.value ?? []).find((a) => normEmail(a.email) === email);
  if (account && !account.emailVerifiedAt && account.status === 'pending_approval') {
    const person = ((await store.get<Row[]>(tkey('persons')))?.value ?? []).find((p) => p.id === account.personId);
    await sendVerification(store, env, account, String(person?.firstName ?? ''));
  }
  return json(200, { ok: true });
}

async function register(req: Request, store: Store, env: Env): Promise<Response> {
  const b = await body(req);
  const at = env.now?.() ?? Date.now();
  const errors: Record<string, string> = {};
  // Only plain strings count as a name, an address or a phone number (a list or object is not turned into text).
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const firstName = str(b.firstName), lastName = str(b.lastName);
  const email = typeof b.email === 'string' ? normEmail(b.email) : '', phone = str(b.phone);
  const units = Array.isArray(b.units) ? [...new Set(b.units.filter((u: unknown) => typeof u === 'string' && UNITS.includes(u)))] as string[] : [];
  if (firstName.length < 2 || firstName.length > 60 || /[<>]/.test(firstName)) errors.firstName = 'Vpiši ime.';
  if (lastName.length < 2 || lastName.length > 60 || /[<>]/.test(lastName)) errors.lastName = 'Vpiši priimek.';
  if (!validEmail(email)) errors.email = 'Vpiši veljaven e-naslov.';
  const pw = passwordProblem(b.password);
  if (pw) errors.password = pw;
  if (b.password !== b.passwordConfirm) errors.passwordConfirm = 'Gesli se ne ujemata.';
  if (!/^\+?[\d\s/()-]{6,20}$/.test(phone)) errors.phone = 'Vpiši telefonsko številko, npr. 040 123 456.';
  if (typeof b.category !== 'string' || !CATEGORIES.includes(b.category)) errors.category = 'Izberi delovno mesto.';
  if (!units.length) errors.units = 'Izberi vsaj en oddelek.';
  if (b.terms !== true) errors.terms = 'Za registracijo se moraš strinjati s pogoji uporabe.';
  const users = (await store.get<User[]>('users'))?.value ?? [];
  const known = (await store.get<Row[]>(tkey('accounts')))?.value ?? [];
  if (!errors.email && (users.some((u) => u.email === email) || known.some((a) => normEmail(a.email) === email))) errors.email = 'Račun s tem e-naslovom že obstaja.';
  if (Object.keys(errors).length) return fail(400, 'Popravi označena polja.', { errors });
  // Only attempts that pass validation count against the limit, so five typing mistakes do not lock a whole ward behind one address.
  if (await overLimit(store, `reg|${env.clientIp?.(req) ?? '-'}`, 5, 3600_000, at)) return fail(429, 'Preveč registracij s te naprave. Poskusi znova čez eno uro.');
  if (known.filter((a) => a.status === 'pending_approval').length >= 40) return fail(429, 'Trenutno čaka preveč registracij. Obrni se na administratorja urnika.');

  const now = new Date().toISOString();
  const person = {
    id: newId('p'), firstName, lastName, displayName: `${firstName} ${lastName}`, email, phone, category: b.category,
    employmentPct: 100, units, independent: b.category === 'specialist', active: false,
  };
  const account = { id: newId('acc'), personId: person.id, email, status: 'pending_approval', roles: ['employee'], editorOf: [], createdAt: now, termsAcceptedAt: now };
  const pass = await hashPassword(b.password);
  await update<User[]>(store, 'users', [], (list) => {
    if (list.some((u) => u.email === email)) throw new Forbidden('Račun s tem e-naslovom že obstaja.');
    return [...list, { accountId: account.id, email, pass, createdAt: now }];
  });
  await update<Row[]>(store, tkey('persons'), [], (l) => [...l, person]);
  const accounts = await update<Row[]>(store, tkey('accounts'), [], (l) => [...l, account]);
  const admins = accounts.filter((a) => a.status === 'active' && (a.roles ?? []).includes('superadmin')).map((a) => a.personId);
  await update<Row[]>(store, tkey('notifications'), [], (l) => [...l, ...admins.map((personId) => ({ id: newId('ntf'), personId, kind: 'user_registered', read: false, createdAt: now, link: 'uporabniki', text: `Nova registracija čaka na odobritev: ${person.displayName}.` }))]);
  await update<Row[]>(store, tkey('audit'), [], (l) => [...l, { id: newId('aud'), at: now, actorId: person.id, action: 'user.registered', detail: `${person.displayName} čaka na odobritev` }]);
  await bumpRev(store);
  await sendVerification(store, env, account, firstName);
  return json(201, { ok: true, status: 'pending_approval', mailed: canMail(env, email) });
}

async function login(req: Request, store: Store, env: Env): Promise<Response> {
  const b = await body(req);
  const email = normEmail(b.email);
  const now = env.now?.() ?? Date.now();
  const ip = env.clientIp?.(req) ?? null;
  const wait = await lockedFor(store, email, ip, now);
  if (wait) return fail(429, `Preveč napačnih poskusov. Poskusi znova čez ${wait} min ali prosi za novo geslo (Pozabljeno geslo).`, { retryMinutes: wait });
  const users = (await store.get<User[]>('users'))?.value ?? [];
  const user = users.find((u) => u.email === email);
  // Always hash, so the answer takes the same time whether the account exists or not.
  const ok = await checkPassword(String(b.password ?? ''), user?.pass ?? null);
  if (!user || !ok) { await noteFailure(store, email, ip, now); return fail(401, 'E-pošta ali geslo ni pravilno.'); }
  const account = ((await store.get<Row[]>(tkey('accounts')))?.value ?? []).find((a) => a.id === user.accountId);
  if (!account) return fail(401, 'E-pošta ali geslo ni pravilno.');
  if (account.status === 'pending_approval') return fail(403, 'Račun čaka na odobritev administratorja. Do takrat podatki urnika niso vidni.', { status: 'pending_approval' });
  if (account.status !== 'active') return fail(403, account.rejected ? 'Registracija je bila zavrnjena. Obrni se na administratorja urnika.' : 'Račun ni aktiven. Obrni se na administratorja urnika.', { status: 'disabled' });
  const token = randomBytes(32).toString('base64url');
  const remember = b.remember !== false;
  await store.set(`sess:${sha(token)}`, { accountId: account.id, exp: now + (remember ? 30 * DAY : DAY / 2), epoch: user.epoch ?? 0 } satisfies Session);
  await store.delete(failKeys(email, ip)[0][0]);
  return json(200, { ok: true }, { 'set-cookie': setCookie(token, remember ? 30 * 86400 : null, env) });
}

async function logout(req: Request, store: Store, env: Env): Promise<Response> {
  const token = cookieOf(req);
  if (token) {
    const s = await store.get<Session>(`sess:${sha(token)}`);
    // The device stops receiving this person's notifications when they sign out on it.
    const endpoint = await body(req).then((b) => b.pushEndpoint, () => undefined);
    if (s && typeof endpoint === 'string') await update<PushSubscriptionData[]>(store, `push:${s.value.accountId}`, [], (l) => l.filter((x) => x.endpoint !== endpoint));
    await store.delete(`sess:${sha(token)}`);
  }
  return json(200, { ok: true }, { 'set-cookie': setCookie('', 0, env) });
}

/** Forgotten password without an e-mail service: the request lands with the administrators, who hand over a one-time link. */
async function forgot(req: Request, store: Store, env: Env): Promise<Response> {
  const email = normEmail((await body(req)).email);
  const users = (await store.get<User[]>('users'))?.value ?? [];
  const user = users.find((u) => u.email === email);
  if (user) {
    const t = await loadTables(store, ['accounts', 'persons']);
    const account = t.accounts.find((a) => a.id === user.accountId);
    const person = t.persons.find((p) => p.id === account?.personId);
    if (account?.status === 'active' && canMail(env, email)) {
      if (await overLimit(store, `fgt|${email}`, 3, 3600_000, env.now?.() ?? Date.now())) return json(200, { ok: true, mailed: true });
      const token = await issueToken(store, 'reset', account.id, 2 * 3600_000, env);
      await sendMail(env, { to: email, subject: 'Urnik UC: novo geslo', text: `Pozdravljen(a),\n\nza nastavitev novega gesla odpri povezavo (velja 2 uri):\n${env.origin}/?reset=${token}\n\nČe gesla nisi zahteval(a), sporočila ne upoštevaj.${FOOT}` });
      return json(200, { ok: true, mailed: true });
    }
    const admins = t.accounts.filter((a) => a.status === 'active' && (a.roles ?? []).includes('superadmin')).map((a) => a.personId);
    const now = new Date().toISOString();
    const tag = `pwreq:${user.accountId}`;
    // One open request per account: repeating the form does not flood the administrators.
    await update<Row[]>(store, tkey('notifications'), [], (l) => l.some((n) => n.tag === tag && !n.read) ? l : [...l, ...admins.map((personId) => ({ tag, id: newId('ntf'), personId, kind: 'password_reset_requested', read: false, createdAt: now, link: 'uporabniki', text: `${person?.displayName ?? email} prosi za novo geslo. Na strani Uporabniki ustvari povezavo za geslo in mu jo pošlji.` }))]);
    await bumpRev(store);
  }
  // Same answer whether the account exists or not.
  return json(200, { ok: true, mailed: canMail(env, email) });
}

async function resetLink(req: Request, store: Store, me: Me, env: Env): Promise<Response> {
  if (!me.roles.includes('superadmin')) return fail(403, 'Povezavo za geslo ustvari administrator.');
  const { accountId, temporary } = await body(req);
  const account = ((await store.get<Row[]>(tkey('accounts')))?.value ?? []).find((a) => a.id === accountId);
  if (!account) return fail(404, 'Računa ni.');
  const token = randomBytes(32).toString('base64url');
  // `temporary`: the password set through this link is only a starting one and must be replaced at the first sign-in.
  await store.set(`reset:${sha(token)}`, { accountId, exp: (env.now?.() ?? Date.now()) + DAY, ...(temporary === true ? { mustChange: true } : {}) });
  await update<Row[]>(store, tkey('audit'), [], (l) => [...l, { id: newId('aud'), at: new Date().toISOString(), actorId: me.personId, action: 'user.reset_link', detail: `Povezava za geslo: ${account.email}` }]);
  return json(200, { token, validHours: 24 });
}

/** Letters and digits that are hard to mix up when read from a screen or a slip of paper. */
const PW_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function temporaryPassword(): string {
  const pick = (set: string, n: number) => Array.from(randomBytes(n), (x) => set[x % set.length]).join('');
  return `${pick(PW_ALPHABET.slice(0, 23), 4)}-${pick(PW_ALPHABET.slice(23, 47), 4)}-${pick('23456789', 4)}`;
}
/** The administrator creates the sign-in: a one-time password that the person must replace at the first sign-in. */
async function tempPassword(req: Request, store: Store, me: Me, env: Env = {}): Promise<Response> {
  if (!me.roles.includes('superadmin')) return fail(403, 'Začasno geslo nastavi administrator.');
  const b = await body(req);
  const { accountId } = b;
  const account = ((await store.get<Row[]>(tkey('accounts')))?.value ?? []).find((a) => a.id === accountId);
  if (!account) return fail(404, 'Računa ni.');
  if (account.id === me.accountId) return fail(400, 'Svoje geslo spremeniš v Profilu.');
  if (account.status !== 'active' && account.status !== 'invited') return fail(400, 'Račun ni aktiven. Najprej ga odobri ali znova aktiviraj.');
  const email = normEmail(account.email);
  if (!validEmail(email)) return fail(400, 'Račun nima veljavnega e-naslova. Popravi ga v podatkih osebe.');
  // The administrator may choose the starting password (it still must be replaced at the first sign-in).
  const chosen = typeof b.password === 'string' && b.password ? b.password : null;
  const weak = chosen ? passwordProblem(chosen) : null;
  if (weak) return fail(400, weak);
  const password = chosen ?? temporaryPassword();
  const pass = await hashPassword(password);
  const now = new Date().toISOString();
  await update<User[]>(store, 'users', [], (list) => {
    if (list.some((u) => u.email === email && u.accountId !== account.id)) throw new Forbidden('Ta e-naslov že uporablja drug račun.');
    const old = list.find((u) => u.accountId === account.id);
    return [...list.filter((u) => u.accountId !== account.id), { accountId: account.id, email, pass, createdAt: old?.createdAt ?? now, epoch: (old?.epoch ?? 0) + 1, mustChange: true }];
  });
  if (account.status === 'invited') {
    await update<Row[]>(store, tkey('accounts'), [], (l) => l.map((a) => (a.id === account.id ? { ...a, status: 'active' } : a)));
    await update<Row[]>(store, tkey('persons'), [], (l) => l.map((p) => (p.id === account.personId ? { ...p, active: true } : p)));
  }
  await unlockLogin(store, email, env.now?.() ?? Date.now());
  await update<Row[]>(store, tkey('audit'), [], (l) => [...l, { id: newId('aud'), at: now, actorId: me.personId, action: 'user.temp_password', detail: `Začasno geslo: ${account.email}` }]);
  await bumpRev(store);
  return json(200, { email, password });
}

async function reset(req: Request, store: Store, env: Env): Promise<Response> {
  const b = await body(req);
  const key = `reset:${sha(String(b.token ?? ''))}`;
  const entry = await store.get<{ accountId: string; exp: number; mustChange?: boolean; used?: boolean }>(key);
  const r = entry && !entry.value.used ? entry : null;
  if (!r || r.value.exp < (env.now?.() ?? Date.now())) return fail(400, 'Povezava ni veljavna ali je potekla. Prosi administratorja za novo.');
  const pw = passwordProblem(b.password);
  if (pw) return fail(400, pw, { errors: { password: pw } });
  if (b.password !== b.passwordConfirm) return fail(400, 'Gesli se ne ujemata.', { errors: { passwordConfirm: 'Gesli se ne ujemata.' } });
  const accounts = (await store.get<Row[]>(tkey('accounts')))?.value ?? [];
  const account = accounts.find((a) => a.id === r.value.accountId);
  if (!account) return fail(400, 'Računa ni več.');
  const pass = await hashPassword(b.password);
  // The link works exactly once: it is claimed with a compare-and-set before anything is written, so parallel requests cannot all succeed.
  if (!(await store.set(key, { ...r.value, used: true }, r.etag))) return fail(400, 'Povezava ni veljavna ali je potekla. Prosi administratorja za novo.');
  await unlockLogin(store, normEmail(account.email), env.now?.() ?? Date.now());
  await update<User[]>(store, 'users', [], (list) => {
    const old = list.find((u) => u.accountId === account.id);
    return [...list.filter((u) => u.accountId !== account.id), { accountId: account.id, email: normEmail(account.email), pass, createdAt: old?.createdAt ?? new Date().toISOString(), epoch: (old?.epoch ?? 0) + 1, ...(r.value.mustChange ? { mustChange: true } : {}) }];
  });
  // An invited person becomes active by setting the password.
  if (account.status === 'invited') {
    await update<Row[]>(store, tkey('accounts'), [], (l) => l.map((a) => (a.id === account.id ? { ...a, status: 'active' } : a)));
    await update<Row[]>(store, tkey('persons'), [], (l) => l.map((p) => (p.id === account.personId ? { ...p, active: true } : p)));
    await bumpRev(store);
  }
  await store.delete(key);
  return json(200, { ok: true });
}

/** Accounts made from the schedules start with a placeholder address; the person enters their own at the first sign-in. */
const PLACEHOLDER_MAIL = /\.invalid$/;
async function changePassword(req: Request, store: Store, me: Me, env: Env): Promise<Response> {
  const b = await body(req);
  const users = (await store.get<User[]>('users'))?.value ?? [];
  const user = users.find((u) => u.accountId === me.accountId);
  if (!user || !(await checkPassword(String(b.current ?? ''), user.pass))) return fail(400, 'Trenutno geslo ni pravilno.', { errors: { current: 'Trenutno geslo ni pravilno.' } });
  const pw = passwordProblem(b.password);
  if (pw) return fail(400, pw, { errors: { password: pw } });
  if (b.password === b.current) return fail(400, 'Novo geslo naj bo drugačno od trenutnega.', { errors: { password: 'Novo geslo naj bo drugačno od trenutnega.' } });
  const account = ((await store.get<Row[]>(tkey('accounts')))?.value ?? []).find((a) => a.id === me.accountId);
  let newEmail: string | null = null;
  if (account && PLACEHOLDER_MAIL.test(String(account.email))) {
    newEmail = normEmail(b.email);
    if (!validEmail(newEmail) || PLACEHOLDER_MAIL.test(newEmail) || /\.test$/.test(newEmail)) return fail(400, 'Vpiši svoj veljaven e-naslov.', { errors: { email: 'Vpiši svoj veljaven e-naslov.' } });
    if (users.some((u) => u.email === newEmail && u.accountId !== me.accountId)) return fail(400, 'Ta e-naslov že uporablja drug račun.', { errors: { email: 'Ta e-naslov že uporablja drug račun.' } });
  }
  const pass = await hashPassword(b.password);
  const epoch = (user.epoch ?? 0) + 1;
  await update<User[]>(store, 'users', [], (l) => l.map((u) => (u.accountId === me.accountId ? { ...u, pass, epoch, mustChange: false, ...(newEmail ? { email: newEmail } : {}) } : u)));
  if (newEmail && account) {
    await update<Row[]>(store, tkey('accounts'), [], (l) => l.map((a) => (a.id === account.id ? { ...a, email: newEmail } : a)));
    await update<Row[]>(store, tkey('persons'), [], (l) => l.map((p) => (p.id === account.personId ? { ...p, email: newEmail } : p)));
    await bumpRev(store);
    await sendVerification(store, env, { ...account, email: newEmail }, '');
  }
  // This device stays signed in; every other session of the account ends.
  const token = cookieOf(req);
  if (token) await update<Session | null>(store, `sess:${sha(token)}`, null, (x) => (x ? { ...x, epoch } : x));
  return json(200, { ok: true });
}

/** JSON with sorted keys: the same row gives the same text whatever order its fields were stored in. */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
class Conflict extends Error {}
/** `base` = the rows as the sender last saw them (JSON, null = did not exist); `versionStatus` = the state of the schedule
 *  versions the sender believes it is writing into. Both let the server refuse a change made on a stale screen. */
interface Op { table: string; upsert?: Row[]; remove?: string[]; base?: Record<string, string | null>; versionStatus?: Record<string, string> }

const overlay = (rows: Row[], p: { put: Map<string, Row>; del: Set<string> }) => [...rows.filter((r) => !p.put.has(r.id as string) && !p.del.has(r.id as string)), ...p.put.values()];

/** The person learns by e-mail when the administrator approves or rejects the registration. */
async function mailDecisions(put: Map<string, Row> | undefined, before: Row[], env: Env) {
  if (!put?.size) return;
  const was = new Map(before.map((a) => [a.id as string, a]));
  for (const a of put.values()) {
    const prev = was.get(a.id);
    if (prev?.status !== 'pending_approval' || a.status === 'pending_approval' || !canMail(env, String(a.email))) continue;
    const ok = a.status === 'active';
    await sendMail(env, { to: String(a.email), subject: ok ? 'Urnik UC: račun je odobren' : 'Urnik UC: registracija ni odobrena', text: ok ? `Tvoj račun je odobren. Prijavi se z e-naslovom in geslom, ki si ju izbral(a):\n${env.origin}/${FOOT}` : `Registracije administrator urnika ni odobril. Za več informacij se obrni nanj.${FOOT}` });
  }
}

/** New notifications also go out by e-mail when the host configured delivery. Failures never block the change. */
async function mailNotifications(put: Map<string, Row> | undefined, before: Record<string, Row[]>, env: Env) {
  if (!env.mail || !put?.size) return;
  const known = new Set(before.notifications.map((n) => n.id));
  const emailOf = new Map(before.accounts.filter((a) => a.status === 'active').map((a) => [a.personId as string, String(a.email)]));
  const batch: Mail[] = [];
  for (const n of put.values()) {
    const to = emailOf.get(n.personId as string);
    if (known.has(n.id) || !to || /\.(test|invalid)$/.test(to)) continue;
    const link = env.origin ? `\n\n${env.origin}/#${typeof n.link === 'string' && /^[a-z-]+$/.test(n.link) ? n.link : 'obvestila'}` : '';
    batch.push({ to, subject: 'Urnik UC: novo obvestilo', text: `${String(n.text ?? '').slice(0, 500)}${link}\n\nTo sporočilo je poslala aplikacija Urnik UC.` });
  }
  if (!batch.length) return;
  try { await env.mail(batch.slice(0, 100)); } catch (e) { console.error('mail failed', e instanceof Error ? e.message : e); }
}

/** Most rows one person may own per table: nobody can grow the data (and the state every device downloads) without bound. */
const OWN_ROW_CAPS: Record<string, number> = { wishes: 800, standingWishes: 60, wishSubmissions: 60, absences: 400, sickReports: 200, requests: 300, swaps: 300, scheduleChat: 3000, messages: 3000 };
/** The same notice to the same person within this time is one notice (double click, second tab, retry). */
const DUPLICATE_WINDOW_MS = 60_000;
const stamp = (r: Row) => Date.parse(String(r.createdAt ?? r.at ?? '')) || 0;

async function mutate(req: Request, store: Store, me: Me, env: Env): Promise<Response> {
  const { ops } = (await body(req)) as { ops: Op[] };
  if (!Array.isArray(ops) || ops.length > 200 || ops.some((op) => !op || typeof op !== 'object' || Array.isArray(op))) return fail(400, 'Neveljavna zahteva.');
  const isAdmin = me.roles.includes('superadmin') || me.roles.includes('unit_editor');
  const rows = ops.reduce((n, op) => n + (op.upsert?.length ?? 0) + (op.remove?.length ?? 0), 0);
  // Schedule work writes whole months at once; everybody else changes a handful of rows.
  if (rows > (isAdmin ? 6000 : 400)) return fail(413, 'Preveč sprememb naenkrat.');
  if (!isAdmin && await overLimit(store, `mut|${me.accountId}`, 240, 600_000, Date.now())) return fail(429, 'Preveč sprememb v kratkem času. Počakaj nekaj minut.');
  for (const op of ops) if (!op || typeof op !== 'object' || !TABLE_NAMES.includes(op.table)) return fail(400, `Neznana tabela ${op?.table}.`);
  const nowMs = env.now?.() ?? Date.now();
  const day = env.now ? new Date(nowMs).toISOString().slice(0, 10) : clockToday();
  // Check every row against the state before the batch, then write table by table.
  const before = await loadTables(store);
  const plan = new Map<string, { put: Map<string, Row>; del: Set<string>; seen: Map<string, string> }>();
  try {
    for (const op of ops) {
      const p = plan.get(op.table) ?? { put: new Map(), del: new Set(), seen: new Map() };
      plan.set(op.table, p);
      const byId = new Map(before[op.table].map((r) => [r.id as string, r]));
      // Somebody else changed the same row, or published the version, since this screen was loaded: nothing is overwritten.
      if (op.base && typeof op.base === 'object') {
        for (const [id, was] of Object.entries(op.base)) {
          if (p.put.has(id) || p.del.has(id)) continue;
          const now = byId.get(id);
          if ((now ? canon(now) : null) !== was) throw new Conflict();
        }
      }
      if (op.versionStatus && typeof op.versionStatus === 'object') {
        for (const [vid, status] of Object.entries(op.versionStatus)) {
          const v = before.versions.find((x) => x.id === vid);
          if (v && v.status !== status) throw new Conflict('Urnik je medtem dobil drugo stanje (npr. objavljen). Prikazano je novo stanje; spremembo po potrebi ponovi v novi različici.');
        }
      }
      for (const row of op.upsert ?? []) {
        if (!row || typeof row.id !== 'string' || !row.id || row.id.length > 200) return fail(400, 'Vrstica brez veljavnega id.');
        if (!p.put.has(row.id) && !p.del.has(row.id)) p.seen.set(row.id, JSON.stringify(byId.get(row.id) ?? null));
        const prevRow = p.put.get(row.id) ?? byId.get(row.id);
        // Sending the same notice again (a double click on "Opomni vse", a second admin) adds nothing.
        if (!prevRow && (op.table === 'notifications' || op.table === 'audit') && [...before[op.table], ...p.put.values()].some((r) => nowMs - stamp(r) < DUPLICATE_WINDOW_MS && (op.table === 'audit' ? r.action === row.action && r.detail === row.detail && r.actorId === row.actorId : r.personId === row.personId && r.kind === row.kind && r.text === row.text))) continue;
        // Wishes are judged together with the submission state this same request sets (unlock, then edit).
        const view = op.table === 'wishes' && plan.has('wishSubmissions') ? { ...before, wishSubmissions: overlay(before.wishSubmissions, plan.get('wishSubmissions')!) }
          : op.table === 'persons' && plan.has('persons') ? { ...before, persons: overlay(before.persons, plan.get('persons')!) } : before; // org moves in one request are judged together (no cycle by two moves)
        const kept = guard(op.table, prevRow, row, me, view, plan.get('versions')?.put, day);
        if (kept) { p.put.set(row.id, kept); p.del.delete(row.id); }
      }
      for (const id of op.remove ?? []) {
        const prev = p.put.get(id) ?? byId.get(id);
        if (!prev) continue;
        if (!p.put.has(id) && !p.del.has(id)) p.seen.set(id, JSON.stringify(byId.get(id) ?? null));
        guard(op.table, prev, undefined, me, before, plan.get('versions')?.put, day);
        p.put.delete(id); p.del.add(id);
      }
    }
    if (!isAdmin) {
      // Quotas: rows a person owns, and notices they may create in one go.
      for (const [table, p] of plan) {
        const cap = OWN_ROW_CAPS[table];
        const fresh = [...p.put.values()].filter((r) => !before[table].some((b) => b.id === r.id));
        if (cap && fresh.length) {
          const owned = before[table].filter((r) => (r.personId ?? r.fromId) === me.personId && !p.del.has(r.id as string)).length;
          if (owned + fresh.length > cap) return fail(413, 'Preveč zapisov. Izbriši stare ali se obrni na administratorja.');
        }
        if (table === 'messages' && fresh.length > 20) return fail(413, 'Preveč sporočil naenkrat.');
        if (table === 'notifications' && fresh.length > 40) return fail(413, 'Preveč obvestil naenkrat.');
      }
      const newNotes = [...(plan.get('notifications')?.put.values() ?? [])].filter((r) => !before.notifications.some((b) => b.id === r.id)).length;
      if (newNotes) {
        const c = await update(store, `rate:${sha(`ntf|${me.accountId}`)}`, { n: 0, until: 0 }, (x) => (x.until < nowMs ? { n: newNotes, until: nowMs + 3600_000 } : { n: x.n + newNotes, until: x.until }));
        if (c.n > 150) return fail(429, 'Preveč obvestil v kratkem času. Poskusi znova čez eno uro.');
      }
    }
    // Two people typed into the same empty cell: the second one is told, instead of the person getting two shifts that day.
    const asg = plan.get('assignments');
    if (asg) {
      const known = new Set(before.assignments.map((r) => r.id as string));
      const fresh = [...asg.put.values()].filter((r) => !known.has(r.id as string) && !r.post);
      if (fresh.length) {
        const taken = new Set(before.assignments.filter((r) => !asg.del.has(r.id as string) && !asg.put.has(r.id as string) && !r.post).map((r) => `${r.versionId}|${r.personId}|${r.date}`));
        if (fresh.some((r) => taken.has(`${r.versionId}|${r.personId}|${r.date}`))) throw new Conflict('V to celico je medtem vpisal nekdo drug. Prikazano je novo stanje; po potrebi ponovi spremembo.');
      }
    }
    // Account e-mail changes by the administrator follow into the sign-in list.
    const acc = plan.get('accounts');
    if (acc) {
      const users = (await store.get<User[]>('users'))?.value ?? [];
      for (const a of acc.put.values()) {
        const mail = normEmail(a.email);
        if (users.some((u) => u.email === mail && u.accountId !== a.id)) return fail(409, `E-naslov ${mail} že uporablja drug račun.`);
      }
      await update<User[]>(store, 'users', [], (l) => l.filter((u) => !acc.del.has(u.accountId)).map((u) => (acc.put.has(u.accountId) ? { ...u, email: normEmail(acc.put.get(u.accountId)!.email) } : u)));
    }
    for (const [table, p] of plan) {
      if (!p.put.size && !p.del.size) continue;
      await update<Row[]>(store, tkey(table), [], (rows) => {
        // The rights were checked against the rows as they were when the request arrived. If somebody changed one of
        // them meanwhile (e.g. the administrator decided the request the person is still editing), nothing is overwritten.
        const cur = new Map(rows.map((r) => [r.id as string, r]));
        for (const [id, was] of p.seen) if (JSON.stringify(cur.get(id) ?? null) !== was) throw new Conflict();
        // A changed row keeps its place (lists such as the schedule grid follow the stored order); new rows go to the end.
        const fresh = new Map(p.put);
        const kept = rows.filter((r) => !p.del.has(r.id as string)).map((r) => { const n = fresh.get(r.id as string); if (n) fresh.delete(r.id as string); return n ?? r; });
        return [...kept, ...fresh.values()];
      });
    }
    await mailDecisions(acc?.put, before.accounts, env);
    await Promise.all([mailNotifications(plan.get('notifications')?.put, before, env), pushNotifications(store, plan.get('notifications')?.put, before, env)]);
  } catch (e) {
    if (e instanceof Conflict) return fail(409, e.message || 'Podatke je medtem spremenil nekdo drug. Prikazano je novo stanje; po potrebi ponovi spremembo.');
    if (e instanceof Forbidden) return fail(403, e.message);
    if (e instanceof Busy) return busy();
    throw e;
  }
  await bumpRev(store);
  return json(200, { ok: true, rev: (await store.get<string>('rev'))?.value ?? '' });
}

const SHEET_NAME = /^[^\\/:*?"<>|\u0000-\u001f]{1,120}$/;
/** GET = is the Google connection set up; POST {name, xlsx: base64} = create the Google Sheet in the shared folder. Administrators only. */
async function sheetRoute(req: Request, me: Me, env: Env): Promise<Response> {
  if (!me.roles.includes('superadmin')) return fail(403, 'Samo vodja urnika lahko ustvari Google Sheet.');
  const missing = env.sheets ? env.sheets.missing() : 'GOOGLE_OAUTH_CLIENT_ID';
  if (req.method === 'GET') return json(200, { ready: !missing, missing });
  if (req.method !== 'POST') return fail(405, 'Metoda ni dovoljena.');
  if (missing || !env.sheets) return fail(503, 'Povezava z Googlom še ni nastavljena.', { status: 'google_not_configured' });
  const b = (await req.json()) as { name?: unknown; xlsx?: unknown };
  if (typeof b.name !== 'string' || !SHEET_NAME.test(b.name) || typeof b.xlsx !== 'string' || b.xlsx.length > 8_000_000) return fail(400, 'Neveljavna zahteva.');
  const bytes = Buffer.from(b.xlsx, 'base64');
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return fail(400, 'Datoteka ni veljaven Excel.');
  try {
    return json(200, { ok: true, ...(await env.sheets.create(b.name, bytes)) });
  } catch (e) {
    return fail(502, e instanceof Error ? e.message : 'Google Drive ni dosegljiv.');
  }
}

export async function handle(req: Request, store: Store, env: Env = {}): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, '').replace(/\/$/, '') || '/';
  try {
    await ensureSeed(store, env);
    if (req.method === 'GET' && path === '/health') return json(200, { ok: true });
    if (req.method === 'POST') {
      // Cross-site forms cannot set this header: a simple CSRF guard on top of SameSite cookies.
      if (req.headers.get('x-uc') !== '1') return fail(403, 'Manjka glava zahteve.');
      if (path === '/register') return await register(req, store, env);
      if (path === '/login') return await login(req, store, env);
      if (path === '/logout') return await logout(req, store, env);
      if (path === '/forgot') return await forgot(req, store, env);
      if (path === '/verify') return await verify(req, store, env);
      if (path === '/resend-verify') return await resendVerify(req, store, env);
      if (path === '/reset') return await reset(req, store, env);
    }
    const cur = await currentUser(req, store, env);
    if (!cur) return fail(401, 'Prijava je potrebna.');
    if (cur.mustChange) {
      // Nothing opens until the password the administrator set is replaced.
      if (req.method === 'POST' && path === '/password') return await changePassword(req, store, cur.me, env);
      if (req.method === 'GET' && path === '/state') return json(200, { mustChangePassword: true, rev: '', me: { personId: cur.me.personId, accountId: cur.me.accountId, name: cur.person.displayName }, askEmail: PLACEHOLDER_MAIL.test(String(cur.account.email)), tables: {} });
      return fail(403, 'Najprej zamenjaj začasno geslo.', { status: 'must_change_password' });
    }
    if (req.method === 'GET' && path === '/state') {
      const rev = (await store.get<string>('rev'))?.value ?? '';
      if (url.searchParams.get('rev') === rev) return json(200, { unchanged: true, rev });
      return json(200, { rev, me: { personId: cur.me.personId, accountId: cur.me.accountId }, tables: readable(await loadTables(store), cur.me) });
    }
    if (path === '/google-sheet') return await sheetRoute(req, cur.me, env);
    const pushed = await pushRoutes(req, path, store, cur.me, env);
    if (pushed) return pushed;
    if (req.method === 'POST' && path === '/mutate') return await mutate(req, store, cur.me, env);
    if (req.method === 'POST' && path === '/reset-link') return await resetLink(req, store, cur.me, env);
    if (req.method === 'POST' && path === '/temp-password') return await tempPassword(req, store, cur.me, env);
    if (req.method === 'POST' && path === '/password') return await changePassword(req, store, cur.me, env);
    return fail(404, 'Ni take poti.');
  } catch (e) {
    if (e instanceof Forbidden) return fail(400, e.message);
    if (e instanceof Busy) return busy();
    if (e instanceof TooBig) return fail(413, 'Zahteva je prevelika.');
    if (e instanceof SyntaxError || e instanceof RangeError) return fail(400, 'Neveljaven JSON.');
    console.error(e);
    // Only the kind of failure goes out (no message text, no addresses): enough to tell a storage fault from a code fault.
    const err = e as { name?: string; status?: number; code?: string | number };
    const diag = [err?.name, err?.status ?? err?.code].filter((x) => x !== undefined).map((x) => String(x).replace(/[^\w .:-]/g, '').slice(0, 40)).join(' ');
    return fail(500, 'Napaka na strežniku. Poskusi znova.', { diag });
  }
}


/**
 * Publish every version whose planned time has come (called by the host's scheduler, see netlify/functions/publish-due.mts).
 * Safe to run twice or in parallel: the version row is claimed with a compare-and-set, notifications have fixed ids,
 * and push/e-mail go out only for the run that won the claim. Returns the ids of versions this run published.
 */
export async function runScheduledPublish(store: Store, env: Env = {}): Promise<string[]> {
  await ensureSeed(store, env);
  const nowMs = (env.now ?? Date.now)();
  const t0 = await loadTables(store, ['versions']);
  const due = dueVersions(t0.versions as never, nowMs);
  const done: string[] = [];
  for (const v of due) {
    const board = BOARDS.find((b) => b.unit === v.unit);
    if (!board) continue;
    const before = await loadTables(store);
    const assignments = before.assignments as any[];
    const previous = latestPublished(before.versions as never, v.month, v.unit);
    const at = new Date(nowMs).toISOString();
    const own = assignments.filter((a) => a.versionId === v.id);
    const diff = previous ? diffAssignments(assignments.filter((a) => a.versionId === previous.id), own, board.layout) : [];
    const touched = diffPersons(diff, board.layout);
    const people = boardPersons(before.persons as never, board, own.map((a) => a.personId));
    const label = `${board.label}, ${formatMonth(v.month)}`;
    const notes: Row[] = people.map((p) => ({
      id: `ntf_pub_${v.id}_${p.id}`, personId: p.id, kind: previous ? 'schedule.updated' : 'schedule.published', read: false, createdAt: at, link: 'moj-urnik',
      text: publishNotificationText({ label, number: v.number, hadPrevious: !!previous, touched: touched.has(p.id) }),
    }));
    // 1. notifications with fixed ids (a repeated run adds nothing), 2. claim the version, 3. delivery only for the winner.
    let fresh: Row[] = [];
    await update<Row[]>(store, tkey('notifications'), [], (rows) => {
      const have = new Set(rows.map((r) => r.id));
      fresh = notes.filter((n) => !have.has(n.id));
      return [...rows, ...fresh];
    });
    let won = false;
    await update<Row[]>(store, tkey('versions'), [], (rows) => {
      won = false;
      return rows.map((r) => {
        if (r.id !== v.id || r.status === 'published' || !r.scheduledAt) return r;
        won = true;
        const { scheduledAt: _drop, ...rest } = r;
        return { ...rest, status: 'published', publishedAt: at };
      });
    });
    if (!won) continue;
    await update<Row[]>(store, tkey('periods'), [], (rows) => {
      const cur = rows.find((p) => p.month === v.month);
      if (cur) return rows.map((p) => (p === cur ? { ...p, status: 'published' } : p));
      const [y, m] = v.month.split('-').map(Number);
      return [...rows, { id: v.month, month: v.month, wishDeadline: new Date(Date.UTC(y, m - 2, 15)).toISOString().slice(0, 10), status: 'published' }];
    });
    await update<Row[]>(store, tkey('audit'), [], (rows) => [...rows, {
      id: `aud_pub_${v.id}`, at, actorId: 'system', action: 'schedule.published',
      detail: `${v.unit} ${v.month} v${v.number}${previous ? `, sprememb glede na v${previous.number}: ${diff.length}` : ''}, obveščenih ${notes.length} (načrtovana objava)`,
    }]);
    await bumpRev(store);
    const put = new Map(fresh.map((n) => [n.id as string, n]));
    await Promise.all([mailNotifications(put, before as never, env), pushNotifications(store, put, before as never, env)]);
    done.push(v.id);
  }
  return done;
}
