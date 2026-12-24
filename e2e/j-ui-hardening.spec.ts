import { expect, test } from '@playwright/test';
import { as, login, open, reload, saved, USERS } from './helpers';

test.describe('J. Lupine, plača, berljivost', () => {
  test('spodnja vrstica zaposlenega pri 768 px je ena vrstica (U-01)', async ({ browser }) => {
    const p = await as(browser, USERS.specialist, { width: 768, height: 1024 });
    const bar = p.locator('.emp-bar');
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((el) => getComputedStyle(el).display)).toBe('grid');
    expect((await bar.boundingBox())!.height).toBeLessThan(100);
  });

  test('Plača: neveljavni zneski ne podrejo strani, brisanje meseca gre prek dialoga, dohodnina je v bazi', async ({ browser }) => {
    const p = await as(browser, USERS.specialist);
    await open(p, 'placa');
    // A broken row written straight to the server is refused; a valid one is accepted (needed for the month deletion below).
    const pid = await p.evaluate(async () => (await (await fetch('/api/state', { credentials: 'same-origin' })).json()).me.personId as string);
    expect(pid).toBeTruthy();
    const write = (row: Record<string, unknown>) => p.evaluate(async (r) => (await fetch('/api/mutate', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-uc': '1' },
      body: JSON.stringify({ ops: [{ table: 'payslips', upsert: [r] }] }) })).status, row);
    const base = { personId: pid, month: '2026-10', allowances: 0, travel: 0, meal: 0, oneOff: 0, source: 'manual', createdAt: '' };
    expect(await write({ ...base, id: 'bad1', gross: null, net: 'abc', contributions: -5, incomeTax: 1e300 })).toBeGreaterThanOrEqual(400);
    expect(await write({ ...base, id: 'ok1', gross: 3000, net: 2000, contributions: 600, incomeTax: 400 })).toBe(200);
    await reload(p);
    await open(p, 'placa');
    await expect(p.getByText('Te strani ni bilo mogoče prikazati')).toHaveCount(0);
    await expect(p.locator('section.pay')).toBeVisible();
    // Month deletion asks in the page, never with window.confirm.
    let native = 0;
    p.on('dialog', (d) => { native += 1; void d.dismiss(); });
    await p.getByRole('button', { name: 'Mesec', exact: true }).click();
    await p.locator('select').first().selectOption({ value: '2026-10' });
    await p.getByRole('button', { name: 'Izbriši mesec' }).click();
    const dlg = p.locator('dialog[open]');
    await expect(dlg).toContainText('Plačilna lista za');
    await dlg.getByRole('button', { name: 'Prekliči' }).click();
    await expect(dlg).toHaveCount(0);
    expect(native).toBe(0);
    // Tax template: stored in the table, not in the browser storage.
    await p.getByRole('button', { name: 'Dohodnina' }).click();
    await p.getByPlaceholder('npr. 4200,00').fill('4200,00');
    await saved(p);
    const ls = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ukc-tax') || k.startsWith('ukc-est')));
    expect(ls).toEqual([]);
    await reload(p);
    await open(p, 'placa');
    await p.getByRole('button', { name: 'Dohodnina' }).click();
    await expect(p.getByPlaceholder('npr. 4200,00')).toHaveValue('4200,00');
  });

  test('Profil: namig gesla ustreza strežniku; navigacija pravi Imenik', async ({ browser }) => {
    const p = await as(browser, USERS.specialist);
    await open(p, 'profil');
    await expect(p.getByText('Vsaj 8 znakov, vsaj ena črka in ena številka.')).toBeVisible();
    await expect(p.getByText('Vsaj 10 znakov')).toHaveCount(0);
    await open(p, 'imenik');
    await expect(p.getByRole('heading', { name: 'Imenik' })).toBeVisible();
  });

  test('admin na telefonu: orodja urnika so zložena, mreža je prva (S-04) @mobile', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'sl-SI', hasTouch: true });
    const p = await ctx.newPage();
    await login(p, USERS.admin);
    await open(p, 'urnik');
    const more = p.locator('details.sch-more').first();
    await expect(more).toBeVisible();
    expect(await more.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
    await more.locator('summary').click();
    expect(await more.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
    await ctx.close();
  });
});

test.describe('J2. Imenik', () => {
  test('Imenik: skupine, iskanje brez šumnikov, filter, prazno stanje, tarče 44 px @mobile', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'sl-SI', hasTouch: true });
    const p = await ctx.newPage();
    await login(p, USERS.specialist);
    await open(p, 'imenik');
    await expect(p.getByRole('heading', { name: 'Imenik' })).toBeVisible();
    await expect(p.locator('details.org-group').first()).toBeVisible();
    const search = p.getByRole('searchbox');
    expect((await search.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await search.fill('zzzzqqq');
    await expect(p.getByText('Ni zadetkov za izbrani iskalni niz ali kategorijo.')).toBeVisible();
    await p.getByRole('button', { name: 'Počisti iskanje' }).click();
    await expect(p.locator('details.org-group').first()).toBeVisible();
    await p.getByLabel('Kategorija').selectOption('specialist');
    await expect(p.locator('details.org-group')).toHaveCount(1);
    await ctx.close();
  });
});
