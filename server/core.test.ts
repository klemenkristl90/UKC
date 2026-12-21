// API tests against the in-memory store: sign-in, registration with approval, access rights.
import { beforeAll, describe, expect, it } from 'vitest';
import { handle, type SeedData } from './core';
import { MemoryStore, PgStore } from './store';
import seed from './seed.generated.json';
import { PGlite } from '@electric-sql/pglite';

const PW = 'Urnik-demo-2027';
const pushed: { endpoint: string; payload: string }[] = [];
const outbox: { to: string; subject: string; text: string }[] = [];
function client(store = new MemoryStore()) {
  const env = { seed: () => structuredClone(seed) as unknown as SeedData, origin: 'https://urnik.example.org', mail: async (b: typeof outbox) => { outbox.push(...b); },
    push: { publicKey: async () => 'PUBLIC', send: async (_s: unknown, subs: { endpoint: string }[], payload: string) => { pushed.push(...subs.map((x) => ({ endpoint: x.endpoint, payload }))); return subs.filter((x) => x.endpoint.includes('gone')).map((x) => x.endpoint); } } };
  let cookie = '';
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await handle(new Request(`http://x/api${path}`, body === undefined
      ? { headers: { cookie } }
      : { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1', cookie, ...headers }, body: JSON.stringify(body) }), store, env);
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: (await res.json()) as any, setCookie: sc };
  };
  return { call, store, fork: () => client(store), login: (email: string, password = PW) => call('/login', { email, password }) };
}
const REG = { firstName: 'Nova', lastName: 'Oseba', email: 'nova@example.test', password: 'Geslo1234', passwordConfirm: 'Geslo1234', phone: '040 123 456', category: 'specialist', units: ['EZB'], terms: true };

describe('push notifications', () => {
  const sub = (id: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: 'k', auth: 'a' } });
  it('a device subscribes, receives new notifications, dead devices are dropped', async () => {
    const c = client();
    await c.login('specialist@urnik-uc.test');
    expect((await c.call('/push-key')).data.key).toBe('PUBLIC');
    expect((await c.call('/push-subscribe', { subscription: sub('one') })).status).toBe(200);
    expect((await c.call('/push-subscribe', { subscription: sub('gone') })).status).toBe(200);
    // Only real push services are accepted: the server never calls an address a client invents.
    expect((await c.call('/push-subscribe', { subscription: { endpoint: 'https://evil.example.org/x', keys: { p256dh: 'k', auth: 'a' } } })).status).toBe(400);
    expect((await c.call('/push-subscribe', { subscription: { endpoint: 'http://fcm.googleapis.com/x', keys: { p256dh: 'k', auth: 'a' } } })).status).toBe(400);
    pushed.length = 0;
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    await admin.call('/mutate', { ops: [{ table: 'notifications', upsert: [{ id: 'n-push-1', personId: 'SPEC02', kind: 'info', text: 'Objavljen je urnik.', link: 'moj-urnik', read: false, createdAt: '2027-01-01T08:00:00Z' }] }] });
    expect(pushed).toHaveLength(2);
    expect(JSON.parse(pushed[0].payload)).toMatchObject({ title: 'Urnik UC', body: 'Objavljen je urnik.', url: '/#moj-urnik' });
    expect((await c.call('/push-key')).data.endpoints).toEqual([sub('one').endpoint]);
    // Nobody receives another person's notification.
    pushed.length = 0;
    await admin.call('/mutate', { ops: [{ table: 'notifications', upsert: [{ id: 'n-push-2', personId: 'SPZ01', kind: 'info', text: 'Zasebno.', read: false, createdAt: '2027-01-01T08:00:00Z' }] }] });
    expect(pushed).toHaveLength(0);
    expect((await c.call('/push-unsubscribe', { endpoint: sub('one').endpoint })).status).toBe(200);
    expect((await c.call('/push-test', {})).status).toBe(400);
  });
  it('needs a session', async () => {
    expect((await client().call('/push-key')).status).toBe(401);
  });
});

describe('sign-in', () => {
  it('rejects everything without a session', async () => {
    const c = client();
    expect((await c.call('/state')).status).toBe(401);
    expect((await c.call('/mutate', { ops: [] })).status).toBe(401);
  });
  it('signs in with the right password only, cookie is HttpOnly', async () => {
    const c = client();
    expect((await c.login('admin@urnik-uc.test', 'napacno-geslo1')).status).toBe(401);
    const ok = await c.login('ADMIN@urnik-uc.test');
    expect(ok.status).toBe(200);
    expect(ok.setCookie).toMatch(/HttpOnly/);
    const s = await c.call('/state');
    expect(s.data.me.personId).toBe('SPEC01');
    expect((await c.call('/logout', {})).status).toBe(200);
    expect((await c.call('/state')).status).toBe(401);
  });
  it('stores only password hashes', async () => {
    const c = client();
    await c.login('admin@urnik-uc.test');
    const users = (await c.store.get<any[]>('users'))!.value;
    expect(JSON.stringify(users)).not.toContain(PW);
    expect(users[0].pass).toMatch(/^scrypt\$/);
  });
  it('locks after repeated wrong passwords', async () => {
    const c = client();
    for (let i = 0; i < 8; i++) await c.login('specialist@urnik-uc.test', 'napacno-geslo1');
    expect((await c.login('specialist@urnik-uc.test')).status).toBe(429);
  });
  it('needs the request header on POST (CSRF)', async () => {
    const c = client();
    const res = await handle(new Request('http://x/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), c.store, {});
    expect(res.status).toBe(403);
  });
});

describe('registration', () => {
  it('validates every field', async () => {
    const c = client();
    const r = await c.call('/register', { ...REG, email: 'ni-mail', password: 'kratko', passwordConfirm: 'x', phone: 'abc', units: [], terms: false, firstName: '' });
    expect(r.status).toBe(400);
    expect(Object.keys(r.data.errors).sort()).toEqual(['email', 'firstName', 'password', 'passwordConfirm', 'phone', 'terms', 'units']);
    expect((await c.call('/register', { ...REG, email: 'admin@urnik-uc.test' })).data.errors.email).toMatch(/že obstaja/);
  });
  it('new account waits for the administrator, then signs in', async () => {
    const c = client();
    expect((await c.call('/register', REG)).status).toBe(201);
    const pending = await c.login(REG.email, REG.password);
    expect(pending.status).toBe(403);
    expect(pending.data.status).toBe('pending_approval');
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    const st = await admin.call('/state');
    const acc = st.data.tables.accounts.find((a: any) => a.email === REG.email);
    expect(acc.status).toBe('pending_approval');
    expect(st.data.tables.notifications.some((n: any) => n.kind === 'user_registered')).toBe(true);
    const person = st.data.tables.persons.find((p: any) => p.id === acc.personId);
    expect((await admin.call('/mutate', { ops: [{ table: 'accounts', upsert: [{ ...acc, status: 'active' }] }, { table: 'persons', upsert: [{ ...person, active: true }] }] })).status).toBe(200);
    expect((await c.login(REG.email, REG.password)).status).toBe(200);
    // New notifications reach active people by e-mail when delivery is configured; demo addresses are skipped.
    outbox.length = 0;
    const mailAcc = { ...acc, status: 'active', email: 'nova@example.org' };
    await admin.call('/mutate', { ops: [{ table: 'accounts', upsert: [mailAcc] }] });
    await admin.call('/mutate', { ops: [{ table: 'notifications', upsert: [
      { id: 'n-mail-1', personId: acc.personId, kind: 'info', text: 'Objavljen je urnik.', link: 'moj-urnik', read: false, createdAt: '2027-01-01T08:00:00Z' },
      { id: 'n-mail-2', personId: 'SPEC02', kind: 'info', text: 'Demo.', read: false, createdAt: '2027-01-01T08:00:00Z' }] }] });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe('nova@example.org');
    expect(outbox[0].text).toContain('https://urnik.example.org/#moj-urnik');
    await admin.call('/mutate', { ops: [{ table: 'accounts', upsert: [{ ...mailAcc, email: REG.email }] }] });
    // A new account is never an administrator.
    expect((await c.call('/state')).data.tables.accounts[0].roles).toEqual(['employee']);
  });
  it('forgotten password: administrator hands over a one-time link', async () => {
    const c = client();
    expect((await c.call('/forgot', { email: 'specialist@urnik-uc.test' })).status).toBe(200);
    expect((await c.call('/forgot', { email: 'nikogar@ni.test' })).status).toBe(200);
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    const link = await admin.call('/reset-link', { accountId: 'acc_SPEC02' });
    expect(link.status).toBe(200);
    expect((await c.call('/reset', { token: link.data.token, password: 'NovoGeslo99', passwordConfirm: 'NovoGeslo99' })).status).toBe(200);
    expect((await c.call('/reset', { token: link.data.token, password: 'NovoGeslo99', passwordConfirm: 'NovoGeslo99' })).status).toBe(400);
    expect((await c.login('specialist@urnik-uc.test')).status).toBe(401);
    expect((await c.login('specialist@urnik-uc.test', 'NovoGeslo99')).status).toBe(200);
    const user = c.fork();
    await user.login('specializant@urnik-uc.test');
    expect((await user.call('/reset-link', { accountId: 'acc_SPEC02' })).status).toBe(403);
  });
});

describe('access rights', () => {
  const c = client();
  let st: any;
  beforeAll(async () => { await c.login('specialist@urnik-uc.test'); st = (await c.call('/state')).data.tables; });
  const put = (table: string, row: any) => c.call('/mutate', { ops: [{ table, upsert: [row] }] });

  it('an employee sees only their own private data', () => {
    expect(st.accounts.map((a: any) => a.personId)).toEqual(['SPEC02']);
    expect(st.wishes.every((w: any) => w.personId === 'SPEC02')).toBe(true);
    expect(st.notifications.every((n: any) => n.personId === 'SPEC02')).toBe(true);
    expect(st.versions.every((v: any) => v.status === 'published')).toBe(true);
    expect(st.persons.find((p: any) => p.id === 'SPEC05').openingBalance).toBeUndefined();
    expect(st.audit.every((a: any) => a.actorId === 'SPEC02')).toBe(true);
  });
  it('an employee cannot use administrator functions', async () => {
    expect((await put('accounts', { ...st.accounts[0], roles: ['superadmin'] })).status).toBe(403);
    expect((await put('shiftTypes', { ...st.shiftTypes[0], name: 'x' })).status).toBe(403);
    expect((await put('assignments', { ...st.assignments[0], code: 'BN1' })).status).toBe(403);
    expect((await put('versions', { ...st.versions[0], status: 'draft' })).status).toBe(403);
  });
  it('an employee cannot change other people\'s data', async () => {
    expect((await put('persons', { ...st.persons.find((p: any) => p.id === 'SPEC05'), phone: '1' })).status).toBe(403);
    expect((await put('wishes', { id: 'w_x', personId: 'SPEC05', date: '2027-02-03', type: 'X', priority: 'must' })).status).toBe(403);
    expect((await put('absences', { id: 'abs_x', personId: 'SPEC02', type: 'LD', from: '2027-02-03', to: '2027-02-04', status: 'approved', createdAt: 'x' })).status).toBe(403);
  });
  it('an employee edits their own profile, but not employment data', async () => {
    const me = st.persons.find((p: any) => p.id === 'SPEC02');
    expect((await put('persons', { ...me, phone: '+386 41 111 222', employmentPct: 10, category: 'guest' })).status).toBe(200);
    const after = (await c.call('/state')).data.tables.persons.find((p: any) => p.id === 'SPEC02');
    expect(after.phone).toBe('+386 41 111 222');
    expect(after.employmentPct).toBe(me.employmentPct);
    expect(after.category).toBe(me.category);
  });
  it('own wishes and own leave request are accepted', async () => {
    expect((await put('wishes', { id: 'w_SPEC02_2027-02-03', personId: 'SPEC02', date: '2027-02-03', type: 'X', priority: 'must' })).status).toBe(200);
    expect((await put('absences', { id: 'abs_y', personId: 'SPEC02', type: 'LD', from: '2027-02-03', to: '2027-02-04', status: 'requested', createdAt: 'x' })).status).toBe(200);
  });
  it('payslips are for the owner only, not even the administrator reads them', async () => {
    expect((await put('payslips', { id: 'pay_1', personId: 'SPEC02', month: '2027-01', gross: 1, net: 1, contributions: 0, incomeTax: 0, allowances: 0, travel: 0, meal: 0, oneOff: 0, source: 'manual', createdAt: 'x' })).status).toBe(200);
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    expect((await admin.call('/state')).data.tables.payslips).toEqual([]);
    expect((await admin.call('/mutate', { ops: [{ table: 'payslips', remove: ['pay_1'] }] })).status).toBe(403);
  });
  it('the administrator cannot change their own role or status', async () => {
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    const acc = (await admin.call('/state')).data.tables.accounts.find((a: any) => a.personId === 'SPEC01');
    expect((await admin.call('/mutate', { ops: [{ table: 'accounts', upsert: [{ ...acc, status: 'disabled' }] }] })).status).toBe(403);
  });
  it('the schedule editor edits schedules of their units but not users', async () => {
    const ed = c.fork();
    await ed.login('vodja@urnik-uc.test');
    const t = (await ed.call('/state')).data.tables;
    expect(t.versions.some((v: any) => v.status === 'draft')).toBe(true);
    expect((await ed.call('/mutate', { ops: [{ table: 'assignments', upsert: [{ ...t.assignments[0], locked: true }] }] })).status).toBe(200);
    expect((await ed.call('/mutate', { ops: [{ table: 'accounts', upsert: [{ ...t.accounts[0], roles: ['superadmin'] }] }] })).status).toBe(403);
  });
});

describe('Postgres store', () => {
  it('behaves like the memory store (optimistic writes, persistence)', async () => {
    const pg = new PGlite();
    const store = new PgStore({ query: (q, p) => pg.query(q, p as any[]) as any });
    expect(await store.set('a', { n: 1 }, null)).toBe(true);
    expect(await store.set('a', { n: 2 }, null)).toBe(false);
    const cur = (await store.get<{ n: number }>('a'))!;
    expect(cur.value.n).toBe(1);
    expect(await store.set('a', { n: 3 }, 'stale')).toBe(false);
    expect(await store.set('a', { n: 3 }, cur.etag)).toBe(true);
    expect((await store.get<{ n: number }>('a'))!.value.n).toBe(3);
    const c = client(store as never);
    expect((await c.login('admin@urnik-uc.test')).status).toBe(200);
    const st = await c.call('/state'); expect(st.data.error ?? '').toBe(''); expect(st.data.tables.persons.length).toBeGreaterThan(50);
  }, 60_000);
});
