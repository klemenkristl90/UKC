import { expect, test, type Page } from '@playwright/test';
import { as, open, saved, USERS } from './helpers';

// Stress of single actions: double click on every outward action, edge input, invalid session in the middle, two people at once.
const state = (page: Page) => page.evaluate(async () => (await fetch('/api/state')).json());
const dialog = (page: Page) => page.locator('[role=dialog], dialog[open]');
function watch(page: Page) {
  const bad: string[] = [];
  page.on('pageerror', (e) => bad.push(`skripta: ${e.message}`));
  page.on('dialog', (d) => { bad.push('nativni dialog'); void d.dismiss(); });
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) bad.push(`${new URL(r.url()).pathname} ${r.status()}`); });
  return bad;
}
/** Makes sure a month that still collects wishes exists, whatever other specs did before. */
async function ensureOpenMonth(browser: import('@playwright/test').Browser) {
  const a = await as(browser, USERS.admin);
  const code = await a.evaluate(async () => (await fetch('/api/mutate', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ ops: [{ table: 'periods', upsert: [{ id: '2028-06', month: '2028-06', wishDeadline: '2028-05-15', status: 'collecting' }] }] }) })).status);
  expect(code).toBe(200);
  await a.context().close();
}
async function newRequest(page: Page, o: { from: string; to: string; text: string; type?: string }) {
  await open(page, 'odsotnosti');
  await page.getByRole('button', { name: /Nova odsotnost/ }).click();
  await page.locator('select[name=type]').selectOption(o.type ?? 'leave');
  await page.locator('input[name=from]').fill(o.from);
  await page.locator('input[name=to]').fill(o.to);
  await page.locator('textarea[name=description]').fill(o.text);
}

test.describe('K. Stres: dejanja', () => {
  test('dvojni klik »Oddaj prošnjo« naredi eno prošnjo', async ({ browser }) => {
    const u = await as(browser, USERS.specialist); const bad = watch(u);
    await newRequest(u, { from: '2027-04-12', to: '2027-04-13', text: 'K dvojni klik' });
    await u.getByRole('button', { name: 'Oddaj prošnjo' }).dblclick();
    await saved(u); await u.waitForTimeout(600);
    const n = (await state(u)).tables.requests.filter((r: any) => r.description === 'K dvojni klik').length;
    expect(n, 'število prošenj po dvojnem kliku').toBe(1);
    expect(bad).toEqual([]);
  });

  test('robni vnosi v prošnji: 10k znakov, emoji, HTML, 29. 2., 31. 12. → 1. 1., poletni čas', async ({ browser }) => {
    const u = await as(browser, USERS.specialist); const bad = watch(u);
    const cases = [
      { from: '2028-02-29', to: '2028-02-29', text: 'prestopni 😀👩‍⚕️' },
      { from: '2027-12-31', to: '2028-01-01', text: 'silvester <img src=x onerror="window.__xss=1">' },
      { from: '2027-03-27', to: '2027-03-30', text: 'poletni čas' },
      { from: '2027-10-30', to: '2027-11-02', text: 'zimski čas' },
      { from: '2027-05-03', to: '2027-05-03', text: 'D'.repeat(10_000) },
    ];
    const results: string[] = [];
    for (const c of cases) {
      await newRequest(u, c);
      await u.getByRole('button', { name: 'Oddaj prošnjo' }).click();
      await u.waitForTimeout(500);
      const msg = (await u.locator('[role=status], .auth-error, [role=alert]').allInnerTexts()).join(' | ').slice(0, 120);
      results.push(`${c.text.slice(0, 12)} → ${msg}`);
      if (await u.getByRole('button', { name: 'Oddaj prošnjo' }).count()) await u.getByRole('button', { name: /Prekliči|Zapri/ }).first().click().catch(() => {});
      await expect(u.locator('main')).toBeVisible();
      await expect(u.getByText('Te strani ni bilo mogoče prikazati')).toHaveCount(0);
    }
    await saved(u);
    expect(await u.evaluate(() => (window as any).__xss)).toBeUndefined();
    const rq = (await state(u)).tables.requests;
    const d = (t: string) => rq.find((r: any) => (r.description ?? '').startsWith(t));
    expect(d('prestopni')?.from, results.join('\n')).toBe('2028-02-29');
    expect(d('silvester')?.to).toBe('2028-01-01');
    expect(d('poletni')?.from).toBe('2027-03-27');
    const big = d('DDDD');
    expect(big === undefined || big.description.length <= 2000, '10k opis: shranjen v celoti (' + (big?.description.length ?? 0) + ')').toBe(true);
    // The stored HTML shows as text, in the list and for the admin.
    await open(u, 'odsotnosti'); await u.waitForTimeout(300);
    expect(await u.locator('main img[src="x"]').count()).toBe(0);
    expect(bad).toEqual([]);
  });

  test('dvojni klik »Potrdi« in »Opomni vse«: ena potrditev, en opomnik na osebo', async ({ browser }) => {
    const u = await as(browser, USERS.specialist);
    await newRequest(u, { from: '2027-06-07', to: '2027-06-08', text: 'K potrdi dvojno' });
    await u.getByRole('button', { name: 'Oddaj prošnjo' }).click(); await saved(u);
    const a = await as(browser, USERS.admin); const bad = watch(a);
    await open(a, 'odsotnosti');
    const card = a.locator('.req-card').filter({ hasText: 'K potrdi dvojno' });
    await card.getByRole('button', { name: 'Vzemi v obravnavo' }).click();
    await card.getByRole('button', { name: 'Potrdi' }).dblclick();
    await saved(a); await a.waitForTimeout(600);
    const st = await state(a);
    const mine = st.tables.notifications.filter((n: any) => n.personId === 'SPEC02' && /Prošnja je potrjena: Dopust, 7\. 6\. 2027/.test(n.text) && n.createdAt > new Date(Date.now() - 120_000).toISOString());
    expect(mine.length, 'obvestil po dvojnem kliku Potrdi: ' + mine.map((n: any) => n.text).join(' / ')).toBeLessThanOrEqual(1);
    expect(st.tables.requests.find((r: any) => r.description === 'K potrdi dvojno').status).toBe('approved');
    // Opomni vse: pick the month that collects wishes.
    await open(a, 'plosca');
    const remind = a.getByRole('button', { name: /Opomni vse/ });
    if (await remind.isEnabled().catch(() => false)) {
      const before = (await state(a)).tables.notifications.length;
      await remind.dblclick(); await saved(a); await a.waitForTimeout(600);
      const after = (await state(a)).tables.notifications;
      const fresh = after.slice(before).filter((n: any) => /opomn|Opomn|želj/i.test(n.text));
      const perPerson = new Map<string, number>();
      for (const n of fresh) perPerson.set(n.personId, (perPerson.get(n.personId) ?? 0) + 1);
      expect(Math.max(0, ...perPerson.values()), 'opomnikov na osebo po dvojnem kliku').toBeLessThanOrEqual(1);
    } else test.info().annotations.push({ type: 'opomba', description: 'gumb Opomni vse ni na voljo v tem mesecu' });
    expect(bad).toEqual([]);
  });

  test('dvojni klik »Oddaj želje« (telefon): ena oddaja, brez napake', async ({ browser }) => {
    await ensureOpenMonth(browser);
    const u = await as(browser, USERS.trainee, { width: 390, height: 844 }); const bad = watch(u);
    await open(u, 'moj-mesec');
    const pick = u.locator('label.wi-inline select').first();
    const openMonth = pick.locator('option', { hasText: 'odprto' });
    if (await openMonth.count()) await pick.selectOption(await openMonth.last().getAttribute('value') as string);
    const btn = u.getByRole('button', { name: /^(Oddaj želje|Ponovno oddaj|Oddaj)$/ }).first();
    await expect(btn).toBeVisible();
    await btn.dblclick(); await saved(u); await u.waitForTimeout(600);
    const subs = (await state(u)).tables.wishSubmissions.filter((s: any) => s.personId === 'SPZ01');
    const byMonth = new Map<string, number>();
    for (const s of subs) byMonth.set(s.month, (byMonth.get(s.month) ?? 0) + 1);
    expect(Math.max(...byMonth.values()), 'oddaj na mesec').toBe(1);
    expect(subs.some((s: any) => s.status === 'submitted')).toBe(true);
    expect(bad).toEqual([]);
  });

  test('dvojni klik »Objavi« v potrditvenem oknu: ena objava, eno obvestilo na osebo', async ({ browser }) => {
    const a = await as(browser, USERS.admin); const bad = watch(a);
    const st0 = await state(a);
    const pubs0 = st0.tables.versions.filter((v: any) => v.month === '2027-02' && v.unit === 'EZB' && v.status === 'published').length;
    const notes0 = st0.tables.notifications.filter((n: any) => n.personId === 'SPEC02' && /bjavljen je urnik/.test(n.text)).length;
    const audit0 = st0.tables.audit.filter((x: any) => x.action === 'schedule.published' && /2027-02/.test(JSON.stringify(x))).length;
    await open(a, 'urnik');
    await a.locator('#sch-month').selectOption('2027-02');
    await a.locator('[role=gridcell][data-r="2"][data-c="4"]').click();
    await a.keyboard.type('BD1'); await a.keyboard.press('Enter');
    await saved(a);
    await a.getByRole('button', { name: 'Objavi', exact: true }).click();
    const ack = dialog(a).locator('input[name=publish-ack]');
    if (await ack.count()) await ack.check();
    const go = dialog(a).getByRole('button', { name: /^Objavi v/ });
    await expect(go).toBeEnabled();
    await go.dblclick();
    await saved(a); await a.waitForTimeout(800);
    const st = await state(a);
    const pubs = st.tables.versions.filter((v: any) => v.month === '2027-02' && v.unit === 'EZB' && v.status === 'published');
    expect(pubs.length - pubs0, 'novih objavljenih različic').toBeLessThanOrEqual(1);
    const notes = st.tables.notifications.filter((n: any) => n.personId === 'SPEC02' && /bjavljen je urnik/.test(n.text) && /februar|2027/.test(n.text));
    expect(notes.length - notes0, 'novih obvestil o objavi za eno osebo').toBeLessThanOrEqual(1);
    expect(st.tables.audit.filter((x: any) => x.action === 'schedule.published' && /2027-02/.test(JSON.stringify(x))).length - audit0, 'novih revizijskih vrstic objave').toBeLessThanOrEqual(1);
    expect(bad).toEqual([]);
  });

  test('seja poteče sredi dejanja: stran ne pade, uporabnik dobi jasno sporočilo ali prijavo', async ({ browser }) => {
    const u = await as(browser, USERS.specialist); const bad = watch(u);
    await newRequest(u, { from: '2027-07-05', to: '2027-07-06', text: 'K seja poteče' });
    await u.evaluate(() => fetch('/api/logout', { method: 'POST', headers: { 'x-uc': '1', 'content-type': 'application/json' }, body: '{}' }));
    await u.getByRole('button', { name: 'Oddaj prošnjo' }).click();
    await u.waitForTimeout(1500);
    const body = await u.locator('body').innerText();
    expect(body).not.toContain('Te strani ni bilo mogoče prikazati');
    const loginShown = await u.locator('input[name=password]').count();
    const msg = /seja|prijav|ni shranjen|Spremembe/i.test(body);
    expect(loginShown > 0 || msg, 'brez razlage po izteku seje').toBe(true);
    expect(bad.filter((b) => !/ 5\d\d/.test(b))).toEqual([]);
  });

  test('seja poteče sredi dejanja: oddaja želja (admin odjavi drugi zavihek)', async ({ browser }) => {
    await ensureOpenMonth(browser);
    const u = await as(browser, USERS.specialist); const bad = watch(u);
    await open(u, 'moj-mesec'); await u.waitForTimeout(400);
    const pick = u.locator('label.wi-inline select').first();
    const openMonth = pick.locator('option', { hasText: 'odprto' });
    if (await openMonth.count()) await pick.selectOption(await openMonth.last().getAttribute('value') as string);
    const btn = u.getByRole('button', { name: /^(Oddaj želje|Ponovno oddaj|Oddaj)$/ }).first();
    await expect(btn).toBeVisible();
    await u.evaluate(() => fetch('/api/logout', { method: 'POST', headers: { 'x-uc': '1', 'content-type': 'application/json' }, body: '{}' }));
    await btn.click({ timeout: 3000 }).catch(() => { test.info().annotations.push({ type: 'opomba', description: 'gumb je izginil takoj po odjavi' }); });
    await u.screenshot({ path: test.info().outputPath('po-odjavi.png') });
    await u.waitForTimeout(1500);
    const body = await u.locator('body').innerText();
    expect(body).not.toContain('Te strani ni bilo mogoče prikazati');
    expect((await u.locator('input[name=password]').count()) > 0 || /seja|prijav|ni shranjen|Spremembe/i.test(body), 'sporočilo po izteku seje').toBe(true);
    expect(bad).toEqual([]);
  });

  test('dva admina vpišeta isto celico hkrati: brez podvojene izmene, drugi dobi sporočilo', async ({ browser }) => {
    const a1 = await as(browser, USERS.admin); const a2 = await as(browser, USERS.admin);
    const v0 = (await state(a1)).tables.versions.filter((x: any) => x.month === '2027-02' && x.unit === 'EZB').length;
    const bad1 = watch(a1); const bad2 = watch(a2);
    for (const a of [a1, a2]) { await open(a, 'urnik'); await a.locator('#sch-month').selectOption('2027-02'); await a.waitForTimeout(500); }
    const cell = (p: Page) => p.locator('[role=gridcell][data-r="3"][data-c="6"]');
    await Promise.all([a1, a2].map(async (p, i) => { await cell(p).click(); await p.keyboard.type(i ? 'BD2' : 'BD1'); await p.keyboard.press('Enter'); }));
    await saved(a1); await a1.waitForTimeout(800);
    const st = await state(a1);
    const v = st.tables.versions.filter((x: any) => x.month === '2027-02' && x.unit === 'EZB');
    const rows = st.tables.assignments.filter((x: any) => v.some((y: any) => y.id === x.versionId) && x.date === '2027-02-06' && x.personId === (st.tables.assignments.find((q: any) => v.some((y: any) => y.id === q.versionId))?.personId));
    expect(v.length - v0, 'novih različic za mesec').toBeLessThanOrEqual(1);
    expect(rows.length).toBeLessThanOrEqual(1);
    await expect(a1.getByText('Te strani ni bilo mogoče prikazati')).toHaveCount(0);
    await expect(a2.getByText('Te strani ni bilo mogoče prikazati')).toHaveCount(0);
    expect([...bad1, ...bad2]).toEqual([]);
  });

  // OPEN (S3-04, rest of U-06): Vodja UC still sees the personal negative balance (a person outside the roster). Remove test.fail() once fixed.
  test.fail('Vodja UC: skrite skrbniške poti in gumbi, ni urejanja', async ({ browser }) => {
    const { headCredentials, openAs } = await import('./k-stress-helpers');
    const head = await headCredentials(browser);
    const h = await openAs(browser, 'head', { width: 1440, height: 900, head });
    for (const route of ['plosca', 'uporabniki', 'nastavitve', 'izvozi']) {
      await open(h, route); await h.waitForTimeout(300);
      const text = await h.locator('main').innerText();
      expect(/Nova registracija|Odobri|Ponastavi geslo|Šifranti in nastavitve/.test(text), `skrbniško besedilo na #${route} za Vodjo UC`).toBe(false);
    }
    await open(h, 'urnik'); await h.waitForTimeout(500);
    const editable = await h.locator('[role=gridcell][tabindex="0"], [role=gridcell]').count();
    const before = await h.evaluate(async () => (await fetch('/api/state')).json().then((s) => s.tables.assignments.length));
    if (editable) { await h.locator('[role=gridcell]').first().click(); await h.keyboard.type('BD1'); await h.keyboard.press('Enter'); }
    await saved(h);
    const after = await h.evaluate(async () => (await fetch('/api/state')).json().then((s) => s.tables.assignments.length));
    expect(after).toBe(before);
    await open(h, 'statistika'); await h.waitForTimeout(400);
    const txt = await h.locator('main').innerText();
    expect(/Saldo ur\s*[−-]\d/.test(txt), 'Vodja UC vidi osebni negativni saldo ur').toBe(false);
  });
});
