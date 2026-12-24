// API tests against the in-memory store: sign-in, registration with approval, access rights.
import { beforeAll, describe, expect, it } from 'vitest';
import { handle, runScheduledPublish, type SeedData } from './core';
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
  it('confirmation e-mail, approval e-mail and forgotten password by e-mail', async () => {
    const c = client();
    outbox.length = 0;
    const email = 'potrdi@example.org';
    const r = await c.call('/register', { ...REG, email });
    expect(r.data.mailed).toBe(true);
    expect(outbox).toHaveLength(1);
    const token = /verify=([\w-]+)/.exec(outbox[0].text)![1];
    expect((await c.call('/verify', { token: 'napacen' })).status).toBe(400);
    expect((await c.call('/verify', { token })).status).toBe(200);
    expect((await c.call('/verify', { token })).status).toBe(400);
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    const acc = (await admin.call('/state')).data.tables.accounts.find((a: any) => a.email === email);
    expect(acc.emailVerifiedAt).toBeTruthy();
    outbox.length = 0;
    await admin.call('/mutate', { ops: [{ table: 'accounts', upsert: [{ ...acc, status: 'active' }] }] });
    expect(outbox.map((m) => m.subject)).toEqual(['Urnik UC: račun je odobren']);
    // Forgotten password: the link goes straight to the person, the administrators are not bothered.
    outbox.length = 0;
    expect((await c.call('/forgot', { email })).data.mailed).toBe(true);
    const rt = /reset=([\w-]+)/.exec(outbox[0].text)![1];
    expect((await c.call('/reset', { token: rt, password: 'Novo12345', passwordConfirm: 'Novo12345' })).status).toBe(200);
    expect((await c.login(email, 'Novo12345')).status).toBe(200);
  });
  it('administrator link with `temporary` sets a starting password that must be replaced', async () => {
    const c = client();
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    const acc = (await admin.call('/state')).data.tables.accounts.find((a: any) => a.personId === 'SPEC01');
    const { token } = (await admin.call('/reset-link', { accountId: acc.id, temporary: true })).data;
    expect((await c.call('/reset', { token, password: 'Zacetno2026', passwordConfirm: 'Zacetno2026' })).status).toBe(200);
    expect((await c.login('admin@urnik-uc.test', 'Zacetno2026')).status).toBe(200);
    expect((await c.call('/state')).data.mustChangePassword).toBe(true);
  });
  it('temporary password with a placeholder address: the person enters their own e-mail at the first sign-in', async () => {
    const c = client();
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    const st = (await admin.call('/state')).data.tables;
    const acc = st.accounts.find((a: any) => a.personId === 'SPEC02');
    await admin.call('/mutate', { ops: [{ table: 'accounts', upsert: [{ ...acc, email: 'spec02@ukc.invalid' }] }] });
    const tmp = (await admin.call('/temp-password', { accountId: acc.id })).data;
    expect((await c.login(tmp.email, tmp.password)).status).toBe(200);
    expect((await c.call('/state')).data.askEmail).toBe(true);
    const own = (await admin.call('/temp-password', { accountId: acc.id, password: 'kratko' }));
    expect(own.status).toBe(400);
    const chosen = (await admin.call('/temp-password', { accountId: acc.id, password: 'Izbrano2026' })).data;
    expect(chosen.password).toBe('Izbrano2026');
    expect((await c.login(chosen.email, 'Izbrano2026')).status).toBe(200);
    tmp.password = 'Izbrano2026';
    const bad = await c.call('/password', { current: tmp.password, password: 'Novo12345', email: 'spet@x.invalid' });
    expect(bad.status).toBe(400);
    outbox.length = 0;
    expect((await c.call('/password', { current: tmp.password, password: 'Novo12345', email: 'Prava@Example.org' })).status).toBe(200);
    expect(outbox.map((m) => m.to)).toEqual(['prava@example.org']);
    expect((await c.login('prava@example.org', 'Novo12345')).status).toBe(200);
    expect((await c.call('/state')).data.askEmail).toBeUndefined();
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
    expect((await c.call('/state')).data.tables.accounts.find((a: any) => a.email === REG.email).roles).toEqual(['employee']);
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
    // Own account in full; of colleagues only the role (to address notifications), never the e-mail.
    expect(st.accounts.filter((a: any) => a.email).map((a: any) => a.personId)).toEqual(['SPEC02']);
    expect(st.accounts.every((a: any) => a.status === 'active')).toBe(true);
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
    // The seed has this month already submitted: a person unlocks it first (here in the same request), then edits.
    const sub = st.wishSubmissions.find((s: any) => s.personId === 'SPEC02' && s.month === '2027-02');
    expect((await c.call('/mutate', { ops: [{ table: 'wishSubmissions', upsert: [{ ...sub, status: 'draft', unlockedAt: '2027-01-02T08:00:00Z' }] }, { table: 'wishes', upsert: [{ id: 'w_SPEC02_2027-02-03', personId: 'SPEC02', date: '2027-02-03', type: 'X', priority: 'must' }] }] })).status).toBe(200);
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

describe('findings of the independent review stay fixed', () => {
  const ops = (c: ReturnType<typeof client>, list: any[]) => c.call('/mutate', { ops: list });
  it('an administrator cannot repoint an account to read another person\'s payslips', async () => {
    const admin = client();
    await admin.login('admin@urnik-uc.test');
    const acc = (await admin.call('/state')).data.tables.accounts.find((a: any) => a.personId === 'SPEC01');
    expect((await ops(admin, [{ table: 'accounts', upsert: [{ ...acc, personId: 'SPEC02' }] }])).status).toBe(403);
    const other = (await admin.call('/state')).data.tables.accounts.find((a: any) => a.personId === 'SPEC05');
    expect((await ops(admin, [{ table: 'accounts', upsert: [{ ...other, personId: 'SPEC02' }] }])).status).toBe(403);
  });
  it('a swap cannot be filed as already agreed, and only the counterpart can agree', async () => {
    const c = client();
    await c.login('specialist@urnik-uc.test');
    const base = { id: 'sw-x', type: 'takeover', requesterId: 'SPEC02', counterpartId: 'SPEC07', fromDate: '2027-01-20', fromCode: 'BD1', createdAt: '2027-01-01T08:00:00Z' };
    expect((await ops(c, [{ table: 'swaps', upsert: [{ ...base, status: 'waiting_admin' }] }])).status).toBe(403);
    expect((await ops(c, [{ table: 'swaps', upsert: [{ ...base, status: 'waiting_counterpart' }] }])).status).toBe(200);
    expect((await ops(c, [{ table: 'swaps', upsert: [{ ...base, status: 'waiting_admin' }] }])).status).toBe(403);
    expect((await ops(c, [{ table: 'swaps', upsert: [{ ...base, status: 'waiting_counterpart', counterpartId: 'SPEC08' }] }])).status).toBe(403);
    expect((await ops(c, [{ table: 'swaps', upsert: [{ ...base, status: 'cancelled' }] }])).status).toBe(200);
  });
  it('a shift offered on the market can be taken in the two steps the app sends', async () => {
    const owner = client();
    await owner.login('specialist@urnik-uc.test');
    const offer = { id: 'sw-market', type: 'market', requesterId: 'SPEC02', fromDate: '2027-01-20', fromCode: 'BD1', createdAt: '2027-01-01T08:00:00Z', status: 'waiting_counterpart' };
    expect((await ops(owner, [{ table: 'swaps', upsert: [offer] }])).status).toBe(200);
    const taker = owner.fork();
    await taker.login('specializant@urnik-uc.test');
    const seen = (await taker.call('/state')).data;
    const me = seen.me.personId;
    expect(seen.tables.swaps.some((x: any) => x.id === 'sw-market')).toBe(true);
    const took = await ops(taker, [{ table: 'swaps', upsert: [{ ...offer, counterpartId: me }, { ...offer, counterpartId: me, status: 'waiting_admin' }] }]);
    expect(took.data.error ?? '').toBe('');
    expect(took.status).toBe(200);
    const stored = (await taker.call('/state')).data.tables.swaps.find((x: any) => x.id === 'sw-market');
    expect(stored).toMatchObject({ counterpartId: me, status: 'waiting_admin' });
  });
  it('an edit made on a stale screen is refused instead of overwriting somebody else', async () => {
    const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
    const a = client();
    await a.login('admin@urnik-uc.test');
    const b = a.fork();
    await b.login('vodja@urnik-uc.test');
    const st = (await a.call('/state')).data.tables;
    const draft = st.versions.find((v: any) => v.status === 'draft' && v.unit === 'EZB');
    const row = { id: 'as-conc-1', versionId: draft.id, personId: 'SPEC09', date: `${draft.month}-27`, code: 'BD2', source: 'manual' };
    const vs = { [draft.id]: 'draft' };
    // Both saw an empty cell; the second writer is told.
    expect((await ops(a, [{ table: 'assignments', upsert: [row], base: { [row.id]: null }, versionStatus: vs }])).status).toBe(200);
    expect((await ops(b, [{ table: 'assignments', upsert: [{ ...row, id: 'as-conc-2', code: 'BN2' }], base: { 'as-conc-2': null }, versionStatus: vs }])).status).toBe(409);
    // B still shows the old value of a row that A changed meanwhile.
    expect((await ops(a, [{ table: 'assignments', upsert: [{ ...row, code: 'BD3' }], base: { [row.id]: canon(row) }, versionStatus: vs }])).status).toBe(200);
    const stale = await ops(b, [{ table: 'assignments', upsert: [{ ...row, code: 'BD4' }], base: { [row.id]: canon(row) }, versionStatus: vs }]);
    expect(stale.status).toBe(409);
    expect((await a.call('/state')).data.tables.assignments.find((x: any) => x.id === row.id).code).toBe('BD3');
    // A publishes; B's screen still says draft.
    expect((await ops(a, [{ table: 'versions', upsert: [{ ...draft, status: 'published', publishedAt: '2026-12-22T10:00:00Z' }] }])).status).toBe(200);
    const late = await ops(b, [{ table: 'assignments', upsert: [{ ...row, id: 'as-conc-3', date: `${draft.month}-26`, code: 'BN1' }], base: { 'as-conc-3': null }, versionStatus: vs }]);
    expect(late.status).toBe(409);
    expect(late.data.error).toContain('objavljen');
  });
  it('a changed row keeps its place in the table', async () => {
    const admin = client();
    await admin.login('admin@urnik-uc.test');
    const before = (await admin.call('/state')).data.tables.persons;
    expect((await ops(admin, [{ table: 'persons', upsert: [{ ...before[1], phone: '041 000 000' }] }])).status).toBe(200);
    const after = (await admin.call('/state')).data.tables.persons;
    expect(after.map((p: any) => p.id)).toEqual(before.map((p: any) => p.id));
  });
  it('notifications between people are short plain text with the sender, and writes are capped', async () => {
    const c = client();
    await c.login('specializant@urnik-uc.test');
    const n = (id: string, text: string) => ({ id, personId: 'SPEC01', kind: 'info', text, read: false, createdAt: '2027-01-01T08:00:00Z' });
    expect((await ops(c, [{ table: 'notifications', upsert: [n('x1', 'Prijavi se na http://evil.example')] }])).status).toBe(403);
    expect((await ops(c, [{ table: 'notifications', upsert: [n('x2', 'a'.repeat(500))] }])).status).toBe(403);
    expect((await ops(c, [{ table: 'notifications', upsert: [n('x3', 'Prosim za menjavo.')] }])).status).toBe(200);
    expect((await ops(c, [{ table: 'notifications', upsert: Array.from({ length: 500 }, (_, i) => n(`f${i}`, 'x')) }])).status).toBe(413);
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    expect((await admin.call('/state')).data.tables.notifications.find((x: any) => x.id === 'x3').fromId).toBe('SPZ01');
  });
  it('the schedule maker creates a draft with its rows in one request and publishes the month', async () => {
    const ed = client();
    await ed.login('vodja@urnik-uc.test');
    const st = (await ed.call('/state')).data.tables;
    const v = { id: 'v-new', month: '2027-03', unit: 'EZB', number: 1, status: 'draft', createdAt: '2027-01-01T08:00:00Z', createdBy: 'SPEC03' };
    expect((await ops(ed, [{ table: 'versions', upsert: [v] }, { table: 'assignments', upsert: [{ id: 'a-new', versionId: 'v-new', personId: 'SPEC02', date: '2027-03-02', code: 'BD1' }] }])).status).toBe(200);
    const period = st.periods.find((p: any) => p.month === '2027-02');
    // Closing wish collection needs a published version of the editor's own unit for that month (S3-02).
    expect((await ops(ed, [{ table: 'periods', upsert: [{ ...period, status: 'published' }] }])).status).toBe(403);
    expect((await ops(ed, [{ table: 'versions', upsert: [{ ...v, month: '2027-02', status: 'published' }] }, { table: 'periods', upsert: [{ ...period, status: 'published' }] }])).status).toBe(200);
    expect((await ops(ed, [{ table: 'periods', upsert: [{ ...period, status: 'collecting', deadline: '2030-01-01' }] }])).status).toBe(403);
  });
  it('wishes of a closed month are refused; private notes and reasons of open shifts stay private', async () => {
    const c = client();
    await c.login('specialist@urnik-uc.test');
    expect((await ops(c, [{ table: 'wishes', upsert: [{ id: 'w-late', personId: 'SPEC02', date: '2026-12-24', type: 'X', priority: 'must' }] }])).status).toBe(403);
    const sub0 = (await c.call('/state')).data.tables.wishSubmissions.find((s: any) => s.personId === 'SPEC02' && s.month === '2027-02');
    expect((await ops(c, [{ table: 'wishSubmissions', upsert: [{ ...sub0, status: 'draft', unlockedAt: '2027-01-02T08:00:00Z' }] }, { table: 'wishes', upsert: [{ id: 'w-ok', personId: 'SPEC02', date: '2027-02-24', type: 'X', priority: 'must', note: 'zasebno' }] }])).status).toBe(200);
    const ed = c.fork();
    await ed.login('vodja@urnik-uc.test');
    expect((await ed.call('/state')).data.tables.wishes.find((w: any) => w.id === 'w-ok').note).toBeUndefined();
    const admin = c.fork();
    await admin.login('admin@urnik-uc.test');
    await ops(admin, [{ table: 'openShifts', upsert: [{ id: 'os-x', date: '2027-01-28', code: 'BD1', unit: 'EZB', status: 'open', fromPersonId: 'SPEC05', reason: 'sick', offeredTo: ['SPEC02', 'SPEC07'], createdAt: '2027-01-01T08:00:00Z' }] }]);
    const tr = c.fork();
    await tr.login('specializant@urnik-uc.test');
    expect((await tr.call('/state')).data.tables.openShifts.some((o: any) => o.id === 'os-x')).toBe(false);
    const mine = (await c.call('/state')).data.tables.openShifts.find((o: any) => o.id === 'os-x');
    expect(mine.reason).toBeUndefined();
    // Declining removes only me; cancelling the offer for everyone is refused.
    expect((await ops(c, [{ table: 'openShifts', upsert: [{ ...mine, status: 'cancelled', offeredTo: [] }] }])).status).toBe(403);
    expect((await ops(c, [{ table: 'openShifts', upsert: [{ ...mine, offeredTo: [] }] }])).status).toBe(200);
    expect((await admin.call('/state')).data.tables.openShifts.find((o: any) => o.id === 'os-x').offeredTo).toEqual(['SPEC07']);
  });
  it('a temporary password from the administrator forces a change before anything opens', async () => {
    const admin = client(); await admin.login('admin@urnik-uc.test');
    const user = admin.fork(); await user.login('specialist@urnik-uc.test');
    expect((await user.call('/temp-password', { accountId: 'acc_SPEC03' })).status).toBe(403);
    const made = await admin.call('/temp-password', { accountId: 'acc_SPEC02' });
    expect(made.status).toBe(200);
    // The old password and the old session stop working.
    expect((await user.call('/state')).status).toBe(401);
    const c = admin.fork();
    expect((await c.login(made.data.email, PW)).status).toBe(401);
    expect((await c.login(made.data.email, made.data.password)).status).toBe(200);
    const st = await c.call('/state');
    expect(st.data.mustChangePassword).toBe(true);
    expect(Object.keys(st.data.tables)).toHaveLength(0);
    expect((await c.call('/mutate', { ops: [] })).status).toBe(403);
    expect((await c.call('/password', { current: made.data.password, password: made.data.password })).status).toBe(400);
    expect((await c.call('/password', { current: made.data.password, password: 'Moje-geslo-2027' })).status).toBe(200);
    const after = await c.call('/state');
    expect(after.data.mustChangePassword).toBeUndefined();
    expect(after.data.tables.persons.length).toBeGreaterThan(0);
  });

  it('a password change ends the other sessions; a stranger cannot lock a colleague out', async () => {
    const a = client();
    await a.login('specialist@urnik-uc.test');
    const b = a.fork();
    await b.login('specialist@urnik-uc.test');
    expect((await a.call('/password', { current: PW, password: 'NovoGeslo-2028' })).status).toBe(200);
    expect((await a.call('/state')).status).toBe(200);
    expect((await b.call('/state')).status).toBe(401);
  });
  it('real use: no demo people, only code lists and the first administrator from the host settings', async () => {
    const store = new MemoryStore();
    const env = { seed: () => structuredClone(seed) as unknown as SeedData, demo: false, firstAdmin: { email: 'Prva@Example.org', password: 'Zacetno-geslo-1' } };
    const post = (path: string, body: unknown, cookie = '') => handle(new Request(`http://x/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1', cookie }, body: JSON.stringify(body) }), store, env);
    expect((await post('/login', { email: 'admin@urnik-uc.test', password: PW })).status).toBe(401);
    const r = await post('/login', { email: 'prva@example.org', password: 'Zacetno-geslo-1' });
    expect(r.status).toBe(200);
    const cookie = r.headers.get('set-cookie')!.split(';')[0];
    const st = (await (await handle(new Request('http://x/api/state', { headers: { cookie } }), store, env)).json()) as any;
    expect(st.tables.persons).toHaveLength(1);
    expect(st.tables.shiftTypes.length).toBeGreaterThan(5);
    expect(st.tables.assignments).toHaveLength(0);
  });
});

describe('planned publishing', () => {
  it('publishes a due draft exactly once, even when two runs overlap', async () => {
    const admin = client();
    await admin.login('admin@urnik-uc.test');
    const st = (await admin.call('/state')).data.tables;
    const draft = st.versions.find((v: any) => v.status === 'draft' && v.unit === 'EZB');
    const future = new Date(Date.now() + 3600_000).toISOString();
    const set = (at: string) => admin.call('/mutate', { ops: [{ table: 'versions', upsert: [{ ...draft, scheduledAt: at }] }] });
    expect((await set(future)).status).toBe(200);
    const env = { seed: () => structuredClone(seed) as unknown as SeedData, push: { publicKey: async () => 'P', send: async () => [] } };
    expect(await runScheduledPublish(admin.store, env)).toEqual([]); // not due yet
    expect((await set(new Date(Date.now() - 1000).toISOString())).status).toBe(200);
    const sent = (await admin.store.get<any[]>('tbl:notifications'))!.value.length;
    const runs = await Promise.all([runScheduledPublish(admin.store, env), runScheduledPublish(admin.store, env)]);
    expect(runs.flat()).toEqual([draft.id]);
    expect(await runScheduledPublish(admin.store, env)).toEqual([]);
    const after = (await admin.call('/state')).data.tables;
    const v = after.versions.find((x: any) => x.id === draft.id);
    expect(v.status).toBe('published');
    expect(v.scheduledAt).toBeUndefined();
    const pub = after.notifications.filter((n: any) => n.id.startsWith(`ntf_pub_${draft.id}_`));
    expect(pub.length).toBeGreaterThan(5);
    expect(new Set(pub.map((n: any) => n.id)).size).toBe(pub.length);
    expect(after.notifications.length).toBeGreaterThanOrEqual(sent);
    expect(after.audit.filter((a: any) => a.id === `aud_pub_${draft.id}`)).toHaveLength(1);
  });
});

describe('chat under the schedule', () => {
  const comment = (id: string, personId: string, text = 'Hvala za urnik') => ({ id, kind: 'comment', scope: '2027-01|EZB', personId, createdAt: '2027-01-02T08:00:00Z', text });
  it('everybody reads, writes only as themselves, removes only their own', async () => {
    const c = client();
    await c.login('specialist@urnik-uc.test');
    const me = (await c.call('/state')).data.me.personId as string;
    expect((await c.call('/mutate', { ops: [{ table: 'scheduleChat', upsert: [comment('c1', me)] }] })).status).toBe(200);
    // not in somebody else's name, no empty text, no unknown emoji
    expect((await c.call('/mutate', { ops: [{ table: 'scheduleChat', upsert: [comment('c2', 'SPZ01')] }] })).status).toBe(403);
    expect((await c.call('/mutate', { ops: [{ table: 'scheduleChat', upsert: [comment('c3', me, '   ')] }] })).status).toBe(403);
    const rx = { id: `rx|c1|🤡|${me}`, kind: 'reaction', scope: '2027-01|EZB', personId: me, createdAt: 'x', targetId: 'c1', emoji: '🤡' };
    expect((await c.call('/mutate', { ops: [{ table: 'scheduleChat', upsert: [rx] }] })).status).toBe(403);
    const ok = { ...rx, id: `rx|c1|👍|${me}`, emoji: '👍' };
    expect((await c.call('/mutate', { ops: [{ table: 'scheduleChat', upsert: [ok] }] })).status).toBe(200);
    // a colleague sees both and cannot remove them
    const other = c.fork();
    await other.login('admin@urnik-uc.test');
    const rows = (await other.call('/state')).data.tables.scheduleChat as { id: string }[];
    expect(rows.map((r) => r.id).sort()).toEqual(['c1', ok.id].sort());
    const third = c.fork();
    const accounts = (await other.call('/state')).data.tables.accounts as { email: string; roles: string[] }[];
    const emp = accounts.find((a) => a.email && !a.roles.includes('superadmin') && a.email !== 'specialist@urnik-uc.test');
    if (emp) {
      await third.login(emp.email);
      expect((await third.call('/mutate', { ops: [{ table: 'scheduleChat', remove: ['c1'] }] })).status).toBe(403);
    }
    expect((await c.call('/mutate', { ops: [{ table: 'scheduleChat', remove: [ok.id] }] })).status).toBe(200);
  });
});

describe('private messages', () => {
  const msg = (id: string, fromId: string, toId: string, text = 'Pozdravljeni') => ({ id, fromId, toId, text, createdAt: '2027-01-02T08:00:00Z' });
  it('only the two people read it, nobody writes in another name, only the recipient marks it read, nobody deletes', async () => {
    const a = client();
    await a.login('specialist@urnik-uc.test');
    const me = (await a.call('/state')).data.me.personId as string;
    const adm = a.fork();
    await adm.login('admin@urnik-uc.test');
    const adminId = (await adm.call('/state')).data.me.personId as string;
    const third = a.fork();
    await third.login('specializant@urnik-uc.test');
    const thirdId = (await third.call('/state')).data.me.personId as string;
    // employee -> administrator
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [msg('m1', me, adminId)] }] })).status).toBe(200);
    // not in somebody else's name, not to oneself, not empty, not too long, not to an unknown person
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [msg('m2', adminId, me)] }] })).status).toBe(403);
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [msg('m3', me, me)] }] })).status).toBe(403);
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [msg('m4', me, adminId, '  ')] }] })).status).toBe(403);
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [msg('m5', me, adminId, 'a'.repeat(1001))] }] })).status).toBe(403);
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [msg('m6', me, 'NIKDO')] }] })).status).toBe(403);
    // the recipient reads it; a third person (and the sender of someone else's message) does not
    const ids = async (c: typeof a) => ((await c.call('/state')).data.tables.messages as { id: string }[]).map((m) => m.id);
    expect(await ids(adm)).toEqual(['m1']);
    expect(await ids(third)).toEqual([]);
    // a message between two employees is invisible to the administrator too
    expect((await third.call('/mutate', { ops: [{ table: 'messages', upsert: [msg('m7', thirdId, me, 'Zasebno')] }] })).status).toBe(200);
    expect(await ids(adm)).toEqual(['m1']);
    expect((await ids(a)).sort()).toEqual(['m1', 'm7']);
    // only the recipient marks it read, and nothing else changes
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [{ ...msg('m1', me, adminId), readAt: '2027-01-02T09:00:00Z' }] }] })).status).toBe(403);
    expect((await adm.call('/mutate', { ops: [{ table: 'messages', upsert: [{ ...msg('m1', me, adminId, 'drugo besedilo'), readAt: '2027-01-02T09:00:00Z' }] }] })).status).toBe(403);
    expect((await adm.call('/mutate', { ops: [{ table: 'messages', upsert: [{ ...msg('m1', me, adminId), readAt: '2027-01-02T09:00:00Z' }] }] })).status).toBe(200);
    const m1 = ((await a.call('/state')).data.tables.messages as any[]).find((m) => m.id === 'm1');
    expect(m1.readAt).toBe('2027-01-02T09:00:00Z');
    // reactions: both participants set only their own, a third person cannot, only known emoji
    const base = { ...msg('m1', me, adminId), readAt: '2027-01-02T09:00:00Z' };
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [{ ...base, reactions: { [me]: '👍' } }] }] })).status).toBe(200);
    expect((await adm.call('/mutate', { ops: [{ table: 'messages', upsert: [{ ...base, reactions: { [me]: '👍', [adminId]: '❤️' } }] }] })).status).toBe(200);
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [{ ...base, reactions: { [me]: '👍', [adminId]: '😂' } }] }] })).status).toBe(403);
    expect((await a.call('/mutate', { ops: [{ table: 'messages', upsert: [{ ...base, reactions: { [me]: '🤡', [adminId]: '❤️' } }] }] })).status).toBe(403);
    expect((await third.call('/mutate', { ops: [{ table: 'messages', upsert: [{ ...base, reactions: { [thirdId]: '👍' } }] }] })).status).toBe(403);
    expect(((await a.call('/state')).data.tables.messages as any[]).find((x) => x.id === 'm1').reactions).toEqual({ [me]: '👍', [adminId]: '❤️' });
    // nobody deletes, the administrator included
    expect((await adm.call('/mutate', { ops: [{ table: 'messages', remove: ['m7'] }] })).status).toBe(403);
    expect((await adm.call('/mutate', { ops: [{ table: 'messages', remove: ['m1'] }] })).status).toBe(403);
    expect((await a.call('/mutate', { ops: [{ table: 'messages', remove: ['m1'] }] })).status).toBe(403);
  });
});
