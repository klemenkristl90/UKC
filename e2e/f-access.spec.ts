import { expect, test } from '@playwright/test';
import { as, open, USERS } from './helpers';

const post = (page: import('@playwright/test').Page, ops: unknown) =>
  page.evaluate(async (o) => (await fetch('/api/mutate', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ ops: o }) })).status, ops);

test.describe('F. Pravice dostopa', () => {
  test('uporabnik ne more odpreti administratorskih strani ne v vmesniku ne prek API', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    for (const route of ['uporabniki', 'nastavitve', 'plosca', 'izvozi', 'urnik']) {
      await open(user, route);
      await user.waitForTimeout(150);
      await expect(user.locator('.emp-app')).toBeVisible();
      await expect(user.getByRole('heading', { name: /^(Uporabniki|Šifranti in nastavitve|Nadzorna plošča|Izvozi)$/ })).toHaveCount(0);
      await expect(user.getByRole('button', { name: 'Povabi osebo' })).toHaveCount(0);
    }
    const state = await user.evaluate(async () => (await fetch('/api/state')).json());
    expect(state.tables.accounts.filter((a: any) => a.email)).toHaveLength(1);
    expect(state.tables.versions.every((v: any) => v.status === 'published')).toBe(true);
    expect(await post(user, [{ table: 'accounts', upsert: [{ ...state.tables.accounts[0], roles: ['superadmin'] }] }])).toBe(403);
    expect(await post(user, [{ table: 'shiftTypes', remove: ['BD1'] }])).toBe(403);
    expect(await post(user, [{ table: 'assignments', remove: [state.tables.assignments[0].id] }])).toBe(403);
    expect(await post(user, [{ table: 'payRates', upsert: [{ ...state.tables.payRates[0], overtimePct: 500 }] }])).toBe(403);
  });

  test('podatki različnih uporabnikov so ločeni', async ({ browser }) => {
    const a = await as(browser, USERS.specialist);
    const b = await as(browser, USERS.trainee);
    const sa = await a.evaluate(async () => (await fetch('/api/state')).json());
    const sb = await b.evaluate(async () => (await fetch('/api/state')).json());
    for (const t of ['wishes', 'wishSubmissions', 'notifications', 'requests', 'timeAdjustments', 'absences', 'sickReports', 'payslips']) {
      expect(sa.tables[t].every((r: any) => r.personId === 'SPEC02'), `${t} of A`).toBe(true);
      expect(sb.tables[t].every((r: any) => r.personId === 'SPZ01'), `${t} of B`).toBe(true);
    }
    // B cannot write into A's data.
    expect(await post(b, [{ table: 'wishes', upsert: [{ id: 'w_SPEC02_2027-02-10', personId: 'SPEC02', date: '2027-02-10', type: 'X', priority: 'must' }] }])).toBe(403);
    expect(await post(b, [{ table: 'requests', upsert: [{ ...sa.tables.requests[0], description: 'vdor' }] }])).toBe(403);
    expect(await post(b, [{ table: 'persons', upsert: [{ ...sb.tables.persons.find((p: any) => p.id === 'SPEC02'), phone: '000' }] }])).toBe(403);
  });

  test('administrator doseže vse upravljavske strani', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    const pages: [string, RegExp][] = [['plosca', /Nadzorna plošča/], ['urnik', /^Urnik,/], ['zahteve', /^Zahteve$/], ['ure', /Ure in obračun/], ['uporabniki', /^Uporabniki$/], ['nastavitve', /Šifranti in nastavitve/], ['izvozi', /^Izvozi$/], ['statistika', /statistika/i]];
    for (const [route, heading] of pages) {
      await open(admin, route);
      await expect(admin.locator('main h2').filter({ hasText: heading }).first()).toBeVisible();
    }
  });

  test('vodja urnika ureja urnik, ne pa uporabnikov', async ({ browser }) => {
    const ed = await as(browser, USERS.editor);
    await expect(ed.locator('.adm-app')).toBeVisible();
    await expect(ed.locator('main h2').filter({ hasText: /^Urnik,/ })).toBeVisible();
    await expect(ed.locator('.adm-nav a', { hasText: 'Uporabniki' })).toHaveCount(0);
    const state = await ed.evaluate(async () => (await fetch('/api/state')).json());
    expect(state.tables.versions.some((v: any) => v.status === 'draft')).toBe(true);
    expect(state.tables.accounts.filter((a: any) => a.email)).toHaveLength(1);
  });
});
