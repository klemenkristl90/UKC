import { expect, test } from '@playwright/test';
import { as, login, open, saved, USERS } from './helpers';

test.describe('G. Povabilo, deljenje, predogled, uvoz plače', () => {
  test('administrator povabi osebo, ustvari povezavo za geslo, oseba si nastavi geslo in se prijavi', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'uporabniki');
    await admin.getByRole('button', { name: 'Povabi osebo' }).click();
    const dlg = admin.locator('dialog[open], [role=dialog]');
    await dlg.getByLabel('Ime', { exact: true }).fill('Vabljena');
    await dlg.getByLabel('Priimek').fill('Oseba');
    await dlg.getByLabel('E-naslov').fill('vabljena@urnik-uc.test');
    await dlg.getByLabel('Kategorija').selectOption({ index: 1 });
    await dlg.getByLabel('Enota za bolezni').check();
    await dlg.getByRole('button', { name: 'Pošlji povabilo' }).click();
    await expect(dlg).toHaveCount(0);
    await saved(admin);
    await admin.getByLabel('Iskanje').fill('vabljena');
    await admin.getByRole('button', { name: /^Povezava za geslo/ }).first().click();
    const link = (await admin.getByTestId('reset-link').innerText()).trim();
    expect(link).toContain('?reset=');

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(link);
    await page.locator('input[name=password]').fill('NovoGeslo-2027');
    await page.locator('input[name=passwordConfirm]').fill('NovoGeslo-2027');
    await page.getByRole('button', { name: 'Shrani novo geslo' }).click();
    await page.getByRole('button', { name: 'Na prijavo' }).click();
    await login(page, 'vabljena@urnik-uc.test', 'NovoGeslo-2027');
    await expect(page.locator('.emp-app')).toBeVisible();
    // The link works only once.
    const again = await (await browser.newContext()).newPage();
    await again.goto(link);
    await again.locator('input[name=password]').fill('DrugoGeslo-2027');
    await again.locator('input[name=passwordConfirm]').fill('DrugoGeslo-2027');
    await again.getByRole('button', { name: 'Shrani novo geslo' }).click();
    await expect(again.getByText(/ni veljavna ali je potekla/)).toBeVisible();
  });

  test('QR vabilo vodi na registracijo', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'uporabniki');
    await admin.getByRole('button', { name: 'QR vabilo' }).click();
    await expect(admin.locator('.qr-box svg')).toBeVisible();
    const link = (await admin.locator('.qr-box .qr-link').innerText()).trim();
    expect(link).toMatch(/#registracija$/);
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(link);
    await expect(page.locator('input[name=passwordConfirm]')).toBeVisible();
    await expect(page.locator('input[name=firstName]')).toBeVisible();
  });

  test('prošnjo za menjavo je mogoče deliti z besedilom in povezavo', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    await open(user, 'zahteve');
    const share = user.locator('.share').first();
    await expect(share).toBeVisible();
    await share.getByRole('button', { name: /Deli/ }).first().click();
    const viber = user.locator('.share-menu a', { hasText: 'Viber' });
    await expect(viber).toBeVisible();
    const href = decodeURIComponent((await viber.getAttribute('href')) ?? '');
    expect(href).toContain('viber://forward?text=');
    expect(href).toContain('#zahteve');
  });

  test('preklop Desktop / Mobile pokaže isto aplikacijo v okvirju telefona', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    await user.getByRole('button', { name: 'Mobile', exact: true }).click();
    const frame = user.frameLocator('iframe.dev-phone');
    await expect(frame.locator('.emp-bar')).toBeVisible();
    await expect(frame.getByRole('heading', { name: 'Moj urnik', exact: true })).toBeVisible();
    await expect(frame.locator('.dev-switch')).toHaveCount(0);
    await user.getByRole('button', { name: 'Desktop', exact: true }).click();
    await expect(user.locator('iframe.dev-phone')).toHaveCount(0);
    await expect(user.locator('.emp-app')).toBeVisible();
    // On a phone there is no switch.
    const phone = await as(browser, USERS.specialist, { width: 390, height: 844 });
    await expect(phone.locator('.dev-switch')).toHaveCount(0);
  });

  test('uvoz plačilne liste iz JSON (izhod skilla) in zasebnost plače', async ({ browser }) => {
    const user = await as(browser, USERS.trainee);
    await open(user, 'placa');
    await user.getByRole('button', { name: 'Uvoz', exact: true }).click();
    await user.locator('textarea').first().fill(JSON.stringify([{ month: '2026-11', gross: '3200,50', net: 2100.4, contributions: 707.31, incomeTax: 420, allowances: 310, travel: 40, meal: 120, oneOff: 0, details: { hours: 176, nightHours: 24 }, note: 'E2E' }]));
    await user.getByRole('button', { name: 'Uvozi', exact: true }).click();
    await saved(user);
    await expect(user.locator('main')).toContainText('november 2026');
    await expect(user.locator('main')).toContainText('2100,40');
    const mine = await user.evaluate(async () => (await fetch('/api/state')).json());
    expect(mine.tables.payslips.some((p: any) => p.month === '2026-11' && p.gross === 3200.5)).toBe(true);
    // Not even the administrator receives it.
    const admin = await as(browser, USERS.admin);
    const theirs = await admin.evaluate(async () => (await fetch('/api/state')).json());
    expect(theirs.tables.payslips.every((p: any) => p.personId === 'SPEC01')).toBe(true);
    // Bad input is refused with a clear message.
    await open(user, 'placa');
    await user.getByRole('button', { name: 'Uvoz', exact: true }).click();
    await user.locator('textarea').first().fill('[{"month":"2026-13","gross":1}]');
    await user.getByRole('button', { name: 'Uvozi', exact: true }).click();
    await expect(user.locator('.auth-error')).toBeVisible();
  });
});
