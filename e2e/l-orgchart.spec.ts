import { expect, test, type Page } from '@playwright/test';
import { as, login, open, reload, saved, USERS } from './helpers';

const post = (page: Page, ops: unknown) =>
  page.evaluate(async (o) => (await fetch('/api/mutate', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ ops: o }) })).status, ops);
const persons = (page: Page) => page.evaluate(async () => (await (await fetch('/api/state')).json()).tables.persons as any[]);
const rowOf = (page: Page, name: string) => page.locator('.org-edit-row', { has: page.getByText(name, { exact: true }) });

async function openOrg(page: Page) {
  await open(page, 'nastavitve');
  await page.getByRole('button', { name: 'Organigram', exact: true }).click();
  await expect(page.getByRole('tree', { name: 'Organigram' })).toBeVisible();
}
async function moveWithButton(page: Page, who: string, under: string) {
  await rowOf(page, who).scrollIntoViewIfNeeded();
  await rowOf(page, who).getByRole('button', { name: 'Premakni pod …' }).click();
  await page.getByRole('group', { name: `Premakni osebo ${who}` }).getByLabel('Nova nadrejena oseba').selectOption({ label: under });
  await page.getByRole('group', { name: `Premakni osebo ${who}` }).getByRole('button', { name: 'Premakni', exact: true }).click();
}

test.describe('L. Organigram', () => {
  test('Vodja urnika premakne osebo z gumbom, zaposleni samo gleda, cikel je zavrnjen', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await openOrg(admin);
    await moveWithButton(admin, 'Specialist 02', 'Specialist 04');
    await expect(admin.getByRole('status').filter({ hasText: 'Specialist 02: zdaj pod osebo Specialist 04' })).toBeVisible();
    await saved(admin);
    expect((await persons(admin)).find((p) => p.id === 'SPEC02').orgParentId).toBe('SPEC04');
    await reload(admin);
    await openOrg(admin);
    // Specialist 04 cannot be moved under their own subordinate: the picker does not even offer them.
    await rowOf(admin, 'Specialist 04').scrollIntoViewIfNeeded();
    await rowOf(admin, 'Specialist 04').getByRole('button', { name: 'Premakni pod …' }).click();
    await expect(admin.getByRole('group', { name: 'Premakni osebo Specialist 04' }).locator('option', { hasText: 'Specialist 02' })).toHaveCount(0);
    // Server refuses a cycle and an unknown parent whatever the screen does.
    const all = await persons(admin);
    expect(await post(admin, [{ table: 'persons', upsert: [{ ...all.find((p) => p.id === 'SPEC04'), orgParentId: 'SPEC02' }] }])).toBe(403);
    expect(await post(admin, [{ table: 'persons', upsert: [{ ...all.find((p) => p.id === 'SPEC04'), orgParentId: 'NOPE' }] }])).toBe(403);

    // The employee sees the tree in the directory, cannot edit it, and cannot write it.
    const emp = await as(browser, USERS.specialist);
    await open(emp, 'imenik');
    await expect(emp.getByRole('radio', { name: 'Organigram' })).toBeChecked();
    await expect(emp.getByRole('tree', { name: 'Organigram' })).toBeVisible();
    await emp.getByRole('searchbox').fill('Specialist 02');
    await expect(emp.getByRole('tree', { name: 'Organigram' }).getByText('Specialist 04').first()).toBeVisible(); // chain of superiors stays
    await open(emp, 'nastavitve');
    await expect(emp.getByRole('button', { name: 'Premakni pod …' })).toHaveCount(0);
    const es = await persons(emp);
    expect(await post(emp, [{ table: 'persons', upsert: [{ ...es.find((p) => p.id === 'SPEC02'), orgParentId: 'SPEC05' }] }])).toBe(200);
    expect((await persons(admin)).find((p) => p.id === 'SPEC02').orgParentId).toBe('SPEC04'); // own-profile save never moves anybody
    expect(await post(emp, [{ table: 'persons', upsert: [{ ...es.find((p) => p.id === 'SPEC03'), orgParentId: 'SPEC05' }] }])).toBe(403);
  });

  test('povleci in spusti: osebo na osebo, cikel prikaže napako', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await openOrg(admin);
    const drag = async (from: string, to: string) => {
      const h = rowOf(admin, from).locator('.org-handle');
      await h.scrollIntoViewIfNeeded();
      const a = (await h.boundingBox())!;
      const t = (await rowOf(admin, to).boundingBox())!;
      await admin.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await admin.mouse.down();
      await admin.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 6 });
      await admin.mouse.up();
    };
    await rowOf(admin, 'Specialist 06').scrollIntoViewIfNeeded();
    await drag('Specialist 06', 'Specialist 05');
    await expect(admin.getByRole('status').filter({ hasText: 'Specialist 06: zdaj pod osebo Specialist 05' })).toBeVisible();
    await saved(admin);
    expect((await persons(admin)).find((p) => p.id === 'SPEC06').orgParentId).toBe('SPEC05');
    await drag('Specialist 05', 'Specialist 06');
    await expect(admin.getByRole('alert').filter({ hasText: 'Premik ni mogoč' })).toBeVisible();
    await saved(admin);
    expect((await persons(admin)).find((p) => p.id === 'SPEC05').orgParentId).toBeUndefined();
  });

  test('telefon 390 px: premik z gumbom, tarče 44 px, brez vodoravnega drsenja @mobile', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'sl-SI', hasTouch: true });
    const p = await ctx.newPage();
    await login(p, USERS.admin);
    await expect(p.locator('.adm-app, .emp-app')).toBeVisible();
    await openOrg(p);
    const btn = rowOf(p, 'Specialist 07').getByRole('button', { name: 'Premakni pod …' });
    await btn.scrollIntoViewIfNeeded();
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await rowOf(p, 'Specialist 07').locator('.org-handle').boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await moveWithButton(p, 'Specialist 07', 'Specialist 08');
    await expect(p.getByRole('status').filter({ hasText: 'Specialist 07: zdaj pod osebo Specialist 08' })).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await ctx.close();
  });
});
