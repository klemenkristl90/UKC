// Independent stress test of the server API (wave 3): wrong roles, edge input, parallel use, expired session.
import { describe, expect, it } from 'vitest';
import { handle, type SeedData } from './core';
import { MemoryStore } from './store';
import seed from './seed.generated.json';

const PW = 'Urnik-demo-2027';
const ADMIN = 'admin@urnik-uc.test', EMP = 'specialist@urnik-uc.test';
function world(nowMs?: number) {
  const store = new MemoryStore();
  const env = (ip: string) => ({ seed: () => structuredClone(seed) as unknown as SeedData, ...(nowMs ? { now: () => nowMs } : {}), clientIp: () => ip });
  const mk = (ip = '9.9.9.9') => {
    let cookie = '';
    const call = async (path: string, body?: unknown, raw?: string) => {
      const res = await handle(new Request(`http://x/api${path}`, body === undefined && raw === undefined
        ? { headers: { cookie } }
        : { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1', cookie }, body: raw ?? JSON.stringify(body) }), store, env(ip));
      const sc = res.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      let data: any = null; try { data = await res.json(); } catch { /* empty */ }
      return { status: res.status, data };
    };
    return { call, mut: (table: string, ...upsert: any[]) => call('/mutate', { ops: [{ table, upsert }] }), rm: (table: string, ...remove: string[]) => call('/mutate', { ops: [{ table, remove }] }), setCookie: (c: string) => { cookie = c; }, getCookie: () => cookie };
  };
  const as = async (email: string, ip?: string) => { const c = mk(ip); const r = await c.call('/login', { email, password: PW }); expect(r.status, email).toBe(200); return c; };
  /** Signs in a seed account without a demo password: admin sets a starting password, the person changes it. */
  const asPerson = async (personId: string) => {
    const a = await as(ADMIN, '2.2.2.2');
    const acc = (await a.call('/state')).data.tables.accounts.find((x: any) => x.personId === personId);
    const email = acc.email as string;
    expect((await a.call('/temp-password', { accountId: acc.id, password: 'Zacetno-geslo-1' })).status).toBe(200);
    const c = mk(); expect((await c.call('/login', { email, password: 'Zacetno-geslo-1' })).status).toBe(200);
    expect((await c.call('/password', { current: 'Zacetno-geslo-1', password: 'Novo-geslo-456', passwordConfirm: 'Novo-geslo-456', email: 'resnicna.oseba@primer.si' })).status).toBe(200);
    return c;
  };
  return { store, mk, as, asPerson };
}
const bad = (s: number) => s >= 400 && s < 500;

describe('wrong role straight against the API', () => {
  it('employee cannot write admin tables, other people\'s rows, roles, periods, shifts', async () => {
    const w = world(); const e = await w.as(EMP);
    const st = (await e.call('/state')).data.tables;
    const attempts: [string, any][] = [
      ['accounts', { ...st.accounts.find((a: any) => a.personId === 'SPEC02'), roles: ['superadmin'] }],
      ['periods', { id: '2027-03', month: '2027-03', status: 'published' }],
      ['assignments', { id: 'x1', personId: 'SPEC02', date: '2027-03-01', shiftTypeId: 'BD1' }],
      ['payRates', { id: 'pr1', overtimePct: 10 }],
      ['monthConfirmations', { id: 'mc1', personId: 'SPEC02', month: '2027-01' }],
      ['audit', { id: 'au1', text: 'x' }],
      ['versions', { id: 'v9', unit: 'EZB', month: '2027-03', status: 'published' }],
      ['wishes', { id: 'wx', personId: 'SPEC05', date: '2027-03-02', type: 'WD' }],
      ['persons', { ...st.persons.find((p: any) => p.id === 'SPEC05'), displayName: 'Hack' }],
      ['timeAdjustments', { id: 'ta1', personId: 'SPEC02', month: '2027-01', hours: 100 }],
    ];
    for (const [t, row] of attempts) expect(await e.mut(t, row).then((r) => r.status), `employee -> ${t}`).toBeGreaterThanOrEqual(400);
  });
  it('head (Vodja UC) is read-only everywhere', async () => {
    const w = world(); const h = await w.asPerson('PRED01');
    const st = (await h.call('/state')).data.tables;
    expect(st.wishes.length).toBeGreaterThan(0);
    for (const t of ['wishes', 'periods', 'assignments', 'versions', 'accounts', 'payRates', 'notifications']) {
      const r = await h.mut(t, { id: `hz_${t}`, personId: 'SPEC05', date: '2027-03-02', type: 'WD', month: '2027-03', status: 'published' });
      expect(r.status, `head -> ${t}`).toBeGreaterThanOrEqual(400);
    }
    expect((await h.call('/reset-link', { accountId: st.accounts[0].id })).status).toBeGreaterThanOrEqual(400);
    expect((await h.call('/temp-password', { accountId: st.accounts[0].id })).status).toBeGreaterThanOrEqual(400);
  });
  it('unit editor of another unit cannot publish a month or touch other unit', async () => {
    const w = world(); const u = await w.asPerson('UREJ01');
    expect((await u.mut('periods', { id: '2027-03', month: '2027-03', status: 'published' })).status).toBeGreaterThanOrEqual(400);
    expect((await u.call('/reset-link', { accountId: 'x' })).status).toBeGreaterThanOrEqual(400);
  });
  it('no session / garbage cookie / forged cookie: 401 everywhere, never 500', async () => {
    const w = world(); const n = w.mk();
    for (const p of ['/state']) expect((await n.call(p)).status).toBe(401);
    for (const p of ['/mutate', '/password', '/reset-link', '/temp-password']) expect((await n.call(p, { ops: [] })).status, p).toBe(401);
    n.setCookie('uc_session=AAAA.BBBB'); expect((await n.call('/state')).status).toBe(401);
    n.setCookie('uc_session=' + 'x'.repeat(5000)); expect((await n.call('/state')).status).toBe(401);
  });
  it('session is invalid in the middle of an action (logout in another tab, password change elsewhere)', async () => {
    const w = world(); const a = await w.as(EMP); const b = w.mk(); b.setCookie(a.getCookie());
    expect((await a.mut('wishes', { id: 'wk1', personId: 'SPEC02', date: '2027-03-03', type: 'WD', priority: 'nice' })).status).toBe(200);
    await b.call('/logout', {});
    const r = await a.mut('wishes', { id: 'wk2', personId: 'SPEC02', date: '2027-03-04', type: 'WD', priority: 'nice' });
    expect(r.status).toBe(401);
    expect((await a.call('/state')).status).toBe(401);
    const c = await w.as(EMP); const d = await w.as(EMP, '3.3.3.3');
    expect((await c.call('/password', { current: PW, password: 'Novo-geslo-456', passwordConfirm: 'Novo-geslo-456' })).status).toBe(200);
    expect((await d.call('/state')).status, 'other device after password change').toBe(401);
  });
  it('S3-01 ops with a null element is a 4xx, not 500', async () => {
    const w = world(); const e = await w.as(EMP);
    expect((await e.call('/mutate', undefined, '{"ops":[null]}')).status).toBeLessThan(500);
  });
  it('malformed bodies: not JSON, array, null, huge, missing ops -> 4xx not 5xx', async () => {
    const w = world(); const e = await w.as(EMP);
    for (const raw of ['not json', '[]', 'null', '{}', '{"ops":"x"}', '{"ops":[{"table":"nope","upsert":[{}]}]}', '{"ops":[{"table":"wishes","upsert":"x"}]}', '{"ops":[{"table":"wishes","upsert":[null]}]}', '{"ops":[{"table":"__proto__","upsert":[{"id":"a"}]}]}', '{"ops":[{"table":"wishes","upsert":[{"id":"__proto__"}]}]}']) {
      const r = await e.call('/mutate', undefined, raw);
      expect(r.status, raw).toBeLessThan(500);
    }
    expect((await e.call('/mutate', undefined, 'x'.repeat(7_000_000))).status).toBeLessThan(500);
  });
});

describe('edge input on rows', () => {
  const ok = { id: 'e0', personId: 'SPEC02', type: 'WD', priority: 'nice' };
  const date = (d: string, extra: any = {}) => ({ ...ok, id: `e_${d}`, date: d, ...extra });
  it('dates: 29. 2., leap year, 31. 12. -> 1. 1., DST days', async () => {
    const w = world(); const e = await w.as(EMP);
    expect((await e.mut('wishes', date('2028-02-29'))).status).toBe(200);
    expect((await e.mut('wishes', date('2027-02-29'))).status).toSatisfy(bad);
    expect((await e.mut('wishes', date('2027-12-31'))).status).toBe(200);
    expect((await e.mut('wishes', date('2028-01-01'))).status).toBe(200);
    expect((await e.mut('wishes', date('2027-03-28'))).status).toBe(200); // DST start
    expect((await e.mut('wishes', date('2027-10-31'))).status).toBe(200); // DST end
    for (const d of ['', 'abc', '2027-13-01', '0001-01-01', '2027-1-1', '2027-02-30', '<script>', '9999-12-31']) expect((await e.mut('wishes', date(d))).status, d).toSatisfy(bad);
    const st = (await e.call('/state')); expect(st.status).toBe(200);
  });
  it('text: empty, 10k chars, emoji, HTML are rejected or stored verbatim, never 5xx', async () => {
    const w = world(); const e = await w.as(EMP);
    const mk = (i: number, label: any) => ({ id: `t${i}`, personId: 'SPEC02', date: '2027-04-05', type: 'WD', priority: 'nice', label });
    expect((await e.mut('wishes', mk(1, ''))).status).toBeLessThan(500);
    expect((await e.mut('wishes', mk(2, 'x'.repeat(10_000)))).status).toSatisfy(bad);
    expect((await e.mut('wishes', mk(3, '😀👩‍⚕️🏥'))).status).toBe(200);
    expect((await e.mut('wishes', mk(4, '<img src=x onerror=alert(1)>'))).status).toBeLessThan(500);
    expect((await e.mut('wishes', mk(5, { a: 1 }))).status).toSatisfy(bad);
    expect((await e.mut('wishes', mk(6, ['a']))).status).toSatisfy(bad);
    const back = (await e.call('/state')).data.tables.wishes.find((x: any) => x.id === 't3');
    expect(back.label).toBe('😀👩‍⚕️🏥');
  });
  it('requests: 10k description, reversed range, 31. 12. -> 1. 1., zero-length', async () => {
    const w = world(); const e = await w.as(EMP);
    const r = (id: string, extra: any) => ({ id, personId: 'SPEC02', type: 'leave', from: '2027-12-30', to: '2028-01-02', status: 'draft', createdAt: '2027-01-01T00:00:00Z', ...extra });
    expect((await e.mut('requests', r('r1', {}))).status).toBe(200);
    expect((await e.mut('requests', r('r2', { from: '2028-01-02', to: '2027-12-30' }))).status).toSatisfy(bad);
    expect((await e.mut('requests', r('r3', { description: 'y'.repeat(10_000) }))).status).toBeLessThan(500);
    expect((await e.mut('requests', r('r4', { description: 'y'.repeat(10_000) }))).status, 'description 10k should be limited').toSatisfy(bad);
    expect((await e.mut('requests', r('r5', { from: '2027-12-31', to: '2027-12-31' }))).status).toBe(200);
  });
  it('profile fields: empty/long name, HTML, avatar javascript:, phone object', async () => {
    const w = world(); const e = await w.as(EMP);
    const me = (await e.call('/state')).data.tables.persons.find((p: any) => p.id === 'SPEC02');
    for (const patch of [{ displayName: '' }, { displayName: 'z'.repeat(4000) }, { displayName: '<b>x</b>' }, { avatar: 'javascript:alert(1)' }, { avatar: 'data:image/svg+xml;base64,AAAA' }, { phone: { a: 1 } }, { firstName: ['a'] }]) {
      const r = await e.mut('persons', { ...me, ...patch });
      expect(r.status, JSON.stringify(patch).slice(0, 40)).toBeGreaterThanOrEqual(400);
    }
    expect((await e.mut('persons', { ...me, displayName: 'Ime 😀' })).status).toBe(200);
  });
  it('income-tax template row (kind tax, month yyyy-00) is saved; a bad one is refused', async () => {
    const w = world(); const e = await w.as(EMP);
    const row = { id: 'tax-SPEC02-2027', personId: 'SPEC02', month: '2027-00', gross: 0, net: 0, contributions: 0, incomeTax: 0, allowances: 0, travel: 0, meal: 0, oneOff: 0, kind: 'tax', source: 'manual', createdAt: '', taxFields: { raw: '4200,00' } };
    expect((await e.mut('payslips', row)).status).toBe(200);
    expect((await e.mut('payslips', { ...row, taxFields: { raw: 5 } })).status).toBeGreaterThanOrEqual(400);
    expect((await e.mut('payslips', { ...row, id: 'tax-x', kind: undefined })).status, 'month 00 without kind tax').toBeGreaterThanOrEqual(400);
  });
  it('money: NaN-like values rejected for payslips / timeAdjustments / payRates', async () => {
    const w = world(); const e = await w.as(EMP); const a = await w.as(ADMIN);
    for (const v of [null, 'abc', -5, 1e300, Infinity]) expect((await e.mut('payslips', { id: 'ps', personId: 'SPEC02', month: '2027-01', gross: v, net: 1, contributions: 1, incomeTax: 1, allowances: 0, travel: 0, meal: 0, oneOff: 0, source: 'manual', createdAt: '' })).status, String(v)).toBeGreaterThanOrEqual(400);
    for (const v of ['abc', 1e308, null]) expect((await a.mut('timeAdjustments', { id: 'ta', personId: 'SPEC02', month: '2027-01', hours: v })).status, String(v)).toSatisfy(bad);
    expect((await a.mut('payRates', { id: 'pr', overtimePct: -1 })).status).toBeGreaterThanOrEqual(400);
  });
  it('wish for a closed month / missing date / foreign person', async () => {
    const w = world(); const e = await w.as(EMP);
    expect((await e.mut('wishes', { id: 'nd', personId: 'SPEC02', type: 'WD' })).status).toSatisfy(bad);
    expect((await e.mut('wishes', date('2026-01-10'))).status, 'published month').toBeGreaterThanOrEqual(400);
    expect((await e.mut('wishes', { ...date('2027-03-02'), personId: 'SPEC05' })).status).toBe(403);
  });
});

describe('abuse and volume', () => {
  it('V-01 row quota per person: 25 x 400 wishes cannot inflate the state', async () => {
    const w = world(); const e = await w.as(EMP);
    let stored = 0; let rejected = 0;
    for (let k = 0; k < 6; k++) {
      const rows = Array.from({ length: 400 }, (_, i) => ({ id: `q${k}_${i}`, personId: 'SPEC02', date: '2027-05-05', type: 'WD', priority: 'nice', label: 'q'.repeat(60) }));
      const r = await e.mut('wishes', ...rows); if (r.status === 200) stored += 400; else rejected++;
    }
    expect(rejected).toBeGreaterThan(0);
    expect(stored).toBeLessThanOrEqual(1200);
    const st = await e.call('/state'); expect(JSON.stringify(st.data).length).toBeLessThan(6_000_000);
  });
  it('V-02 register with 500k duplicate units and non-string names stays small', async () => {
    const w = world(); const n = w.mk('7.7.7.7');
    const body = { email: 'neznan@demo.invalid', password: 'Dolgo-geslo-123', passwordConfirm: 'Dolgo-geslo-123', firstName: ['a'], lastName: { x: 1 }, units: Array(500_000).fill('EZB') };
    const r = await n.call('/register', body); expect(r.status).toBeLessThan(500);
    const a = await w.as(ADMIN); const st = JSON.stringify((await a.call('/state')).data);
    expect(st.length).toBeLessThan(2_000_000);
    expect(st).not.toContain('[object Object]');
  });
  it('V-04 employee cannot spam notifications to others', async () => {
    const w = world(); const e = await w.as(EMP);
    const rows = Array.from({ length: 300 }, (_, i) => ({ id: `sp${i}`, personId: 'SPEC05', fromId: 'SPEC02', kind: 'swap_request', text: `spam ${i}`, read: false, createdAt: new Date().toISOString() }));
    const r = await e.mut('notifications', ...rows);
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
  it('V-07 unit editor cannot close wish collection of a month without a draft of their unit', async () => {
    const w = world(); const u = await w.asPerson('UREJ01'); const e = await w.as(EMP);
    const cur = (await u.call('/state')).data.tables.periods.find((p: any) => p.id === '2027-02');
    expect(cur).toBeTruthy();
    expect((await u.mut('periods', { ...cur, status: 'published' })).status).toBeGreaterThanOrEqual(400);
    expect((await e.mut('periods', { ...cur, status: 'published' })).status).toBeGreaterThanOrEqual(400);
  });
  it('V-07 employee cannot close wish collection', async () => {
    const w = world(); const e = await w.as(EMP);
    const cur = (await e.call('/state')).data.tables.periods.find((p: any) => p.id === '2027-02');
    expect((await e.mut('periods', { ...cur, status: 'published' })).status).toBeGreaterThanOrEqual(400);
  });
  it('A3 login lock-out: IP+mail, correct password gives a clear message with minutes; reset clears it', async () => {
    const w = world(); const n = w.mk('5.5.5.5');
    for (let i = 0; i < 9; i++) await n.call('/login', { email: EMP, password: 'wrong-wrong-1' });
    const r = await n.call('/login', { email: EMP, password: PW });
    expect(r.status).toBe(429); expect(r.data.retryMinutes ?? r.data.error ?? r.data.message).toBeTruthy();
    const other = w.mk('6.6.6.6'); expect((await other.call('/login', { email: EMP, password: PW })).status, 'another IP is not locked').toBe(200);
    const nx = w.mk('5.5.5.5'); expect((await nx.call('/login', { email: ADMIN, password: PW })).status, 'other mail from the same IP').toBe(200);
  });
  it('A2 reset link: 10 parallel -> exactly one; temp password forces change', async () => {
    const w = world(); const a = await w.as(ADMIN);
    const acc = (await a.call('/state')).data.tables.accounts.find((x: any) => x.personId === 'SPEC05');
    const { token } = (await a.call('/reset-link', { accountId: acc.id })).data;
    const body = { token, password: 'Novo-geslo-123', passwordConfirm: 'Novo-geslo-123' };
    const res = await Promise.all(Array.from({ length: 10 }, () => w.mk().call('/reset', body)));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
  });
  const parallelWorld = async () => {
    const w = world();
    const emps = [await w.as('specialist@urnik-uc.test', '10.0.0.0'), await w.as('vodja@urnik-uc.test', '10.0.0.1'), await w.as('specializant@urnik-uc.test', '10.0.0.2')];
    const adm = [await w.as(ADMIN, '10.1.0.1'), await w.as(ADMIN, '10.1.0.2')];
    return { emps, adm };
  };
  const ids = ['SPEC02', 'SPEC03', 'SPZ01'];
  const jobsOf = (emps: any[], adm: any[], i: number) => [
    ...emps.map((c, k) => c.mut('wishes', { id: `par_${k}_${i}`, personId: ids[k], date: `2027-03-${String(1 + (i % 28)).padStart(2, '0')}`, type: 'WD', priority: 'nice' })),
    ...adm.map((c, k) => c.mut('assignments', { id: `pa_${k}_${i}`, personId: 'SPEC05', date: `2027-03-${String(1 + (i % 28)).padStart(2, '0')}`, code: 'BD1', versionId: 'x' })),
  ];
  it('parallel users on the same month: 5 simultaneous writers x 20 rounds, no 5xx, nothing lost', async () => {
    const { emps, adm } = await parallelWorld();
    const all: any[] = [];
    for (let i = 0; i < 20; i++) all.push(...await Promise.all(jobsOf(emps, adm, i)));
    expect(all.filter((r) => r.status >= 500).map((r) => r.status)).toHaveLength(0);
    const st = (await adm[0].call('/state')); expect(st.status).toBe(200);
    expect(st.data.tables.wishes.filter((x: any) => x.id.startsWith('par_')).length).toBe(all.filter((r, i) => r.status === 200 && i % 5 < 3).length);
  });
  it('burst of 100 simultaneous writes answers 200/409/429/503, never a bare 500', async () => {
    const { emps, adm } = await parallelWorld();
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => jobsOf(emps, adm, i)).flat());
    expect(new Set(res.map((r) => r.status)).size).toBeGreaterThan(0);
    expect(res.filter((r) => r.status >= 500 && r.status !== 503).length, 'status counts: ' + JSON.stringify(res.reduce((m: any, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {}))).toBe(0);
  });
  it('same row written by two sessions at once (double click on submit): last write wins, one row', async () => {
    const w = world(); const e = await w.as(EMP); const e2 = w.mk(); e2.setCookie(e.getCookie());
    const row = { id: 'sub_SPEC02_2027-03', personId: 'SPEC02', month: '2027-03', status: 'submitted', wantedDayShifts: 5, wantedNightShifts: 3, submittedAt: '2027-02-01T10:00:00Z' };
    const res = await Promise.all([e.mut('wishSubmissions', row), e2.mut('wishSubmissions', row), e.mut('wishSubmissions', row)]);
    expect(res.every((r) => r.status === 200 || r.status === 409), JSON.stringify(res.map((r) => r.status))).toBe(true);
    const st = (await e.call('/state')).data.tables.wishSubmissions.filter((x: any) => x.id === row.id);
    expect(st).toHaveLength(1);
  });
  it('notification idempotent: the same id twice does not duplicate', async () => {
    const w = world(); const a = await w.as(ADMIN);
    const n = { id: 'nt_dup', personId: 'SPEC02', kind: 'schedule_published', text: 'x', read: false, createdAt: new Date().toISOString() };
    await Promise.all([a.mut('notifications', n), a.mut('notifications', n)]);
    expect((await a.call('/state')).data.tables.notifications.filter((x: any) => x.id === 'nt_dup')).toHaveLength(1);
  });
});
