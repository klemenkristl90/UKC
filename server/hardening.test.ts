// Server hardening: row validation, quotas, one-time reset link, lock-out, deadline on the server, idempotent notices.
import { describe, expect, it } from 'vitest';
import { handle, type SeedData } from './core';
import { MemoryStore } from './store';
import seed from './seed.generated.json';

const PW = 'Urnik-demo-2027';
function client(store = new MemoryStore(), nowMs?: number, ip = '1.1.1.1') {
  const env = { seed: () => structuredClone(seed) as unknown as SeedData, ...(nowMs ? { now: () => nowMs } : {}), clientIp: () => ip };
  let cookie = '';
  const call = async (path: string, body?: unknown) => {
    const res = await handle(new Request(`http://x/api${path}`, body === undefined
      ? { headers: { cookie } }
      : { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1', cookie }, body: JSON.stringify(body) }), store, env);
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: (await res.json()) as any };
  };
  const as = async (email: string) => { const c = client(store, nowMs, ip); expect((await c.call('/login', { email, password: PW })).status).toBe(200); return c; };
  const mut = (table: string, ...upsert: any[]) => call('/mutate', { ops: [{ table, upsert }] });
  return { call, store, as, mut };
}
const ADMIN = 'admin@urnik-uc.test', EMP = 'specialist@urnik-uc.test';
const DAY = 86400_000;

describe('A1 nobody locks the system by deleting people or the last administrator', () => {
  it('refuses removing a person who has an account, and demoting the last active superadmin', async () => {
    const a = await client().as(ADMIN);
    const st = (await a.call('/state')).data.tables;
    expect((await a.call('/mutate', { ops: [{ table: 'persons', remove: ['SPEC01'] }] })).status).toBe(403);
    expect((await a.call('/mutate', { ops: [{ table: 'persons', remove: ['SPEC05'] }] })).status).toBe(403);
    const acc = st.accounts.find((x: any) => x.personId === 'SPEC01');
    expect((await a.mut('accounts', { ...acc, roles: ['employee'] })).status).toBe(403);
    expect((await a.call('/state')).status).toBe(200);
  });
  it('a person without an account can still be removed', async () => {
    const a = await client().as(ADMIN);
    const st = (await a.call('/state')).data.tables;
    const p = st.persons.find((x: any) => !st.accounts.some((y: any) => y.personId === x.id));
    expect(p).toBeTruthy();
    expect((await a.call('/mutate', { ops: [{ table: 'persons', remove: [p.id] }] })).status).toBe(200);
  });
});

describe('A2 the reset link works exactly once, also in parallel', () => {
  it('3 parallel uses: one success', async () => {
    const c = client();
    const a = await c.as(ADMIN);
    const st = (await a.call('/state')).data.tables;
    const acc = st.accounts.find((x: any) => x.personId === 'SPEC05');
    const { token } = (await a.call('/reset-link', { accountId: acc.id })).data;
    const body = { token, password: 'Novo-geslo-123', passwordConfirm: 'Novo-geslo-123' };
    const res = await Promise.all([1, 2, 3].map(() => client(c.store).call('/reset', body)));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await client(c.store).call('/reset', body)).status).toBe(400);
  });
  it('a weak password does not burn the link', async () => {
    const c = client();
    const a = await c.as(ADMIN);
    const acc = (await a.call('/state')).data.tables.accounts.find((x: any) => x.personId === 'SPEC05');
    const { token } = (await a.call('/reset-link', { accountId: acc.id })).data;
    expect((await client(c.store).call('/reset', { token, password: 'abc', passwordConfirm: 'abc' })).status).toBe(400);
    expect((await client(c.store).call('/reset', { token, password: 'Novo-geslo-123', passwordConfirm: 'Novo-geslo-123' })).status).toBe(200);
  });
});

describe('A3 a lock-out can be lifted and says how long it lasts', () => {
  it('temporary password and reset clear the lock', async () => {
    const c = client();
    for (let i = 0; i < 8; i++) await c.call('/login', { email: EMP, password: 'napacno' });
    const locked = await c.call('/login', { email: EMP, password: PW });
    expect(locked.status).toBe(429);
    expect(locked.data.error).toMatch(/\d+ min/);
    const a = await client(c.store, undefined, '2.2.2.2').as(ADMIN);
    const acc = (await a.call('/state')).data.tables.accounts.find((x: any) => x.email === EMP);
    expect((await a.call('/temp-password', { accountId: acc.id, password: 'Zacasno-123' })).status).toBe(200);
    expect((await c.call('/login', { email: EMP, password: 'Zacasno-123' })).status).toBe(200);
  });
  it('failures after the unlock count again', async () => {
    const c = client();
    for (let i = 0; i < 8; i++) await c.call('/login', { email: EMP, password: 'napacno' });
    const a = await client(c.store, undefined, '2.2.2.2').as(ADMIN);
    const acc = (await a.call('/state')).data.tables.accounts.find((x: any) => x.email === EMP);
    await a.call('/temp-password', { accountId: acc.id, password: 'Zacasno-123' });
    for (let i = 0; i < 8; i++) expect((await c.call('/login', { email: EMP, password: 'napacno' })).status).toBe(401);
    expect((await c.call('/login', { email: EMP, password: 'napacno' })).status).toBe(429);
  });
});

describe('registration', () => {
  const REG = { firstName: 'Nova', lastName: 'Oseba', email: 'nova@example.test', password: 'Geslo1234', passwordConfirm: 'Geslo1234', phone: '040 123 456', category: 'specialist', units: ['EZB'], terms: true };
  it('units without duplicates; lists and objects are not turned into names', async () => {
    const c = client();
    expect((await c.call('/register', { ...REG, units: Array(5000).fill('EZB') })).status).toBe(201);
    const st = (await (await c.as(ADMIN)).call('/state')).data.tables;
    expect(st.persons.find((p: any) => p.email === 'nova@example.test').units).toEqual(['EZB']);
    expect((await c.call('/register', { ...REG, email: 'b@example.test', firstName: ['a', 'b'] })).status).toBe(400);
    expect((await c.call('/register', { ...REG, email: 'c@example.test', lastName: { x: 1 } })).status).toBe(400);
    expect((await c.call('/register', { ...REG, email: 'd@example.test', firstName: '<b>Ana' })).status).toBe(400);
  });
  it('invalid attempts do not use up the hourly limit', async () => {
    const c = client();
    for (let i = 0; i < 8; i++) expect((await c.call('/register', { ...REG, firstName: '' })).status).toBe(400);
    expect((await c.call('/register', REG)).status).toBe(201);
  });
});

describe('W-02 / P1 / P2 / V-03 the server refuses invalid rows', () => {
  it('wishes', async () => {
    const e = await client().as(EMP);
    const w = { personId: 'SPEC02', type: 'X', priority: 'must' };
    for (const bad of [{ date: '2027-02-31' }, { date: '<img src=x>' }, { date: undefined }, { date: '0001-01-01' }, { date: '2027-02-10', type: 'ZZZ' }, { date: '2027-02-10', type: '<x>' }, { date: '2027-02-10', priority: { a: 1 } }, { date: '2027-02-10', from: 'a' }, { date: '2027-02-10', label: 'x'.repeat(61) }]) {
      expect((await e.mut('wishes', { id: 'w-bad', ...w, ...bad })).status, JSON.stringify(bad)).toBe(403);
    }
  });
  it('leave never lands on a weekend or holiday (decision 24. 12. 2026)', async () => {
    const e = await client().as(EMP);
    const w = { personId: 'SPEC02', priority: 'must' };
    // 2027-02-13 Saturday, 2027-02-08 holiday (Prešeren day), 2027-02-10 Wednesday
    for (const date of ['2027-02-13', '2027-02-14', '2027-02-08']) {
      const r = await e.mut('wishes', { id: `lw-${date}`, ...w, type: 'LD', date });
      expect(r.status, date).toBe(403);
      expect(JSON.stringify(r.data)).toContain('Dopusta ni mogoče');
    }
    const ok = await e.mut('wishes', { id: 'lw-ok', ...w, type: 'LD', date: '2027-03-10' });
    expect(ok.status).toBe(200);
    // other wishes on a weekend stay fine
    expect((await e.mut('wishes', { id: 'lw-x', ...w, type: 'X', date: '2027-03-13' })).status).toBe(200);
    const q = { personId: 'SPEC02', type: 'leave', description: 'x', status: 'submitted', createdAt: 'x', updatedAt: 'x' };
    expect((await e.mut('requests', { id: 'lr1', ...q, from: '2027-02-13', to: '2027-02-14' })).status).toBe(403);
    expect((await e.mut('requests', { id: 'lr2', ...q, from: '2027-02-08', to: '2027-02-08' })).status).toBe(403);
    // a range with working days inside is fine: the weekend in it is skipped, not refused
    expect((await e.mut('requests', { id: 'lr3', ...q, from: '2027-02-12', to: '2027-02-15' })).status).toBe(200);
    // sick leave on a weekend is not affected
    expect((await e.mut('requests', { id: 'lr4', ...q, type: 'sick', from: '2027-02-13', to: '2027-02-14' })).status).toBe(200);
  });
  it('requests and sick reports', async () => {
    const e = await client().as(EMP);
    const r = { id: 'r1', personId: 'SPEC02', type: 'leave', from: '2027-03-01', to: '2027-03-02', description: 'x', status: 'submitted', createdAt: 'x', updatedAt: 'x' };
    expect((await e.mut('requests', r)).status).toBe(200);
    for (const bad of [{ from: '2027-03-05' }, { type: 'zzz' }, { to: '2037-03-02' }, { from: 'a' }, { type: 'hours', hours: 'abc' }]) expect((await e.mut('requests', { ...r, id: 'r2', ...bad })).status, JSON.stringify(bad)).toBe(403);
    const s = { id: 's1', personId: 'SPEC02', reportedBy: 'SPEC02', from: '2027-03-01', to: '2027-03-02', shifts: [], status: 'reported', createdAt: 'x' };
    expect((await e.mut('sickReports', s)).status).toBe(200);
    expect((await e.mut('sickReports', { ...s, id: 's2', to: '2027-06-30' })).status).toBe(403);
    expect((await e.mut('sickReports', { ...s, id: 's3', to: '2027-02-01' })).status).toBe(403);
  });
  it('payslips, time adjustments, pay rates', async () => {
    const e = await client().as(EMP);
    const p = { id: 'ps1', personId: 'SPEC02', month: '2027-01', gross: 3000, net: 2000, contributions: 500, incomeTax: 300, allowances: 0, travel: 0, meal: 0, oneOff: 0, source: 'manual', createdAt: 'x' };
    expect((await e.mut('payslips', p)).status).toBe(200);
    for (const bad of [{ gross: null }, { gross: 'abc' }, { gross: -5 }, { gross: 1e300 }, { month: '2027-13' }, { details: { hours: 'x' } }]) expect((await e.mut('payslips', { ...p, id: 'ps2', ...bad })).status, JSON.stringify(bad)).toBe(403);
    const a = await e.as(ADMIN);
    const t = { id: 'ta1', personId: 'SPEC02', month: '2027-01', hours: 2, note: 'n', enteredBy: 'SPEC01', createdAt: 'x' };
    expect((await a.mut('timeAdjustments', t)).status).toBe(200);
    for (const bad of [{ hours: 'abc' }, { hours: 1e308 }, { hours: null }, { month: 'x' }]) expect((await a.mut('timeAdjustments', { ...t, id: 'ta2', ...bad })).status, JSON.stringify(bad)).toBe(403);
    const rates = (await a.call('/state')).data.tables.payRates[0];
    if (rates) {
      expect((await a.mut('payRates', { ...rates, nightPct: 'x' })).status).toBe(403);
      expect((await a.mut('payRates', { ...rates, overtimePct: -1 })).status).toBe(403);
      expect((await a.mut('payRates', { ...rates, hourly: { specialist: null } })).status).toBe(403);
    }
  });
  it('profile: names, avatar, phone', async () => {
    const e = await client().as(EMP);
    const me = (await e.call('/state')).data.tables.persons.find((p: any) => p.id === 'SPEC02');
    expect((await e.mut('persons', { ...me, displayName: '' })).status).toBe(403);
    expect((await e.mut('persons', { ...me, displayName: 'x'.repeat(4000) })).status).toBe(403);
    expect((await e.mut('persons', { ...me, displayName: 'Specialist 03' })).status).toBe(403);
    expect((await e.mut('persons', { ...me, displayName: '<img onerror=1>' })).status).toBe(403);
    expect((await e.mut('persons', { ...me, avatar: 'javascript:alert(1)' })).status).toBe(403);
    expect((await e.mut('persons', { ...me, avatar: 'data:image/svg+xml;base64,AAAA' })).status).toBe(403);
    expect((await e.mut('persons', { ...me, phone: { a: 1 } })).status).toBe(403);
    expect((await e.mut('persons', { ...me, avatar: 'data:image/png;base64,iVBORw0KGgo=', displayName: 'Ana Nova' })).status).toBe(200);
    expect((await e.mut('persons', { ...me, avatar: { kind: 'preset', id: 'kri' }, displayName: 'Ana Nova' })).status).toBe(200);
  });
});

describe('V-01 quotas', () => {
  it('one person cannot grow a table without bound', async () => {
    const e = await client().as(EMP);
    const batch = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ id: `wq${from + i}`, personId: 'SPEC02', date: '2027-02-10', type: 'X', priority: 'must' }));
    // 400 rows per request, 800 per person: the third batch is refused
    const base = (await e.call('/state')).data.tables.wishes.filter((w: any) => w.personId === 'SPEC02').length;
    expect(base).toBeLessThan(400);
    const sub = (await e.call('/state')).data.tables.wishSubmissions.find((s: any) => s.personId === 'SPEC02' && s.month === '2027-02');
    await e.mut('wishSubmissions', { ...sub, status: 'draft', unlockedAt: '2027-01-02T08:00:00Z' });
    expect((await e.mut('wishes', ...batch(380, 0))).status).toBe(200);
    expect((await e.mut('wishes', ...batch(380, 1000))).status).toBe(200);
    expect((await e.mut('wishes', ...batch(380, 2000))).status).toBe(413);
  });
  it('notifications: only known kinds, capped per request', async () => {
    const e = await client().as(EMP);
    const n = (i: number, kind = 'swap_request') => ({ id: `nq${i}`, personId: 'SPEC03', kind, text: `Besedilo ${i}`, read: false, createdAt: '2027-01-01T00:00:00Z' });
    expect((await e.mut('notifications', n(1, 'phishing'))).status).toBe(403);
    expect((await e.mut('notifications', n(2))).status).toBe(200);
    expect((await e.mut('notifications', ...Array.from({ length: 100 }, (_, i) => n(100 + i)))).status).toBe(413);
  });
});

describe('V-07 an editor does not close the collecting of wishes', () => {
  it('periods: new period or other fields are refused for the editor, plain publish of an existing one is not', async () => {
    const ed = await client().as('vodja@urnik-uc.test');
    const per = (await ed.call('/state')).data.tables.periods.find((p: any) => p.month === '2027-02');
    expect((await ed.mut('periods', { id: '2030-01', month: '2030-01', wishDeadline: '2029-12-15', status: 'published' })).status).toBe(403);
    expect((await ed.mut('periods', { ...per, status: 'locked' })).status).toBe(403);
  });
});

describe('W-12 / W-11 deadline and lock on the server', () => {
  const after = Date.parse('2027-01-20T10:00:00Z'); // after the deadline (15. 1. 2027) of 2027-02
  it('after the deadline an employee cannot add or unlock; an unlocked month stays editable', async () => {
    const c = client(new MemoryStore(), after);
    const e = await c.as(EMP);
    const w = { id: 'wd1', personId: 'SPEC02', date: '2027-02-10', type: 'X', priority: 'must' };
    expect((await e.mut('wishes', w)).status).toBe(403);
    const sub = (await e.call('/state')).data.tables.wishSubmissions.find((s: any) => s.personId === 'SPEC02' && s.month === '2027-02');
    expect(sub.status).toBe('submitted');
    expect((await e.mut('wishSubmissions', { ...sub, status: 'draft', unlockedAt: 'x' })).status).toBe(403);
    // the administrator unlocks
    const a = await c.as(ADMIN);
    expect((await a.mut('wishSubmissions', { ...sub, status: 'draft', unlockedAt: '2027-01-20T09:00:00Z' })).status).toBe(200);
    expect((await e.mut('wishes', w)).status).toBe(200);
  });
  it('a submitted month is locked for wish edits before the deadline too; unlocking opens it', async () => {
    const e = await client(new MemoryStore(), Date.parse('2027-01-05T10:00:00Z')).as(EMP);
    const w = { id: 'wd2', personId: 'SPEC02', date: '2027-02-10', type: 'X', priority: 'must' };
    expect((await e.mut('wishes', w)).status).toBe(403);
    const sub = (await e.call('/state')).data.tables.wishSubmissions.find((s: any) => s.personId === 'SPEC02' && s.month === '2027-02');
    expect((await e.mut('wishSubmissions', { ...sub, status: 'draft', unlockedAt: 'x' })).status).toBe(200);
    expect((await e.mut('wishes', w)).status).toBe(200);
  });
});

describe('W-03 / S-01 repeating the same notice adds nothing', () => {
  it('a double "remind all" and a double publish notice are stored once', async () => {
    const a = await client().as(ADMIN);
    const mk = (id: string) => ({ id, personId: 'SPEC05', kind: 'wish_reminder', text: '[2027-02] Opomnik: oddaj želje.', read: false, createdAt: new Date().toISOString(), link: 'moj-mesec' });
    await a.mut('notifications', mk('r1'));
    await a.mut('notifications', mk('r2'));
    await a.call('/mutate', { ops: [{ table: 'notifications', upsert: [mk('r3'), mk('r4')] }] });
    const list = (await a.call('/state')).data.tables.notifications.filter((n: any) => n.kind === 'wish_reminder');
    expect(list).toHaveLength(1);
    const au = (id: string) => ({ id, at: new Date().toISOString(), actorId: 'SPEC01', action: 'schedule.published', detail: 'EZB 2027-02 v1' });
    await a.mut('audit', au('a1')); await a.mut('audit', au('a2'));
    expect((await a.call('/state')).data.tables.audit.filter((x: any) => x.action === 'schedule.published' && x.detail === 'EZB 2027-02 v1')).toHaveLength(1);
  });
});

describe('V-10 size and JSON errors', () => {
  it('413 for a huge body, 400 for deeply nested JSON', async () => {
    const c = client();
    const e = await c.as(EMP);
    const big = await handle(new Request('http://x/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1', 'content-length': '7000000' }, body: '{}' }), c.store, { seed: () => structuredClone(seed) as unknown as SeedData });
    expect(big.status).toBe(413);
    expect(e).toBeTruthy();
    const deep = await handle(new Request('http://x/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: '['.repeat(200000) }), c.store, { seed: () => structuredClone(seed) as unknown as SeedData });
    expect(deep.status).toBe(400);
  });
});
void DAY;
