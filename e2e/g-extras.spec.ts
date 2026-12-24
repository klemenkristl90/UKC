import { expect, test } from '@playwright/test';
import { as, login, open, PW, reload, saved, USERS } from './helpers';

test.describe('G. Povabilo, deljenje, predogled, uvoz plače', () => {
  test('administrator ustvari račun z začasnim geslom; oseba mora ob prvi prijavi izbrati svoje', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'uporabniki');
    await admin.getByRole('button', { name: 'Dodaj uporabnika' }).click();
    const dlg = admin.locator('dialog[open], [role=dialog]');
    const mail = `zacasna${Date.now() % 100000}@urnik-uc.test`;
    await dlg.getByLabel('Ime', { exact: true }).fill('Začasna');
    await dlg.getByLabel('Priimek').fill('Oseba');
    await dlg.getByLabel('E-naslov').fill(mail);
    await dlg.getByLabel('Kategorija').selectOption({ index: 1 });
    await dlg.getByLabel('Enota za bolezni').check();
    await dlg.getByRole('button', { name: 'Ustvari račun' }).click();
    await admin.getByRole('button', { name: 'Ustvari začasno geslo' }).click();
    const temp = (await admin.getByTestId('temp-password').innerText()).trim();
    expect(temp).toMatch(/^\w{4}-\w{4}-\d{4}$/);

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto('/');
    await page.locator('input[name=email]').fill(mail);
    await page.locator('input[name=password]').fill(temp);
    await page.getByRole('button', { name: 'Prijavi se' }).click();
    await expect(page.getByRole('heading', { name: 'Nastavi svoje geslo' })).toBeVisible();
    // Nothing of the app is reachable before the change, also not by address.
    await page.goto('/#uradni-urnik');
    await expect(page.getByRole('heading', { name: 'Nastavi svoje geslo' })).toBeVisible();
    expect((await page.request.post('/api/mutate', { headers: { 'x-uc': '1' }, data: { ops: [] } })).status()).toBe(403);
    await page.locator('input[name=current]').fill(temp);
    await page.locator('input[name=password]').fill('Moje-geslo-2027');
    await page.locator('input[name=passwordConfirm]').fill('Moje-geslo-2027');
    await page.getByRole('button', { name: 'Shrani geslo in nadaljuj' }).click();
    await expect(page.locator('.emp-app, .adm-app')).toBeVisible();
    await page.reload();
    await expect(page.locator('.emp-app, .adm-app')).toBeVisible();
    await ctx.close();
    await admin.context().close();
  });

  test('administrator povabi osebo, ustvari povezavo za geslo, oseba si nastavi geslo in se prijavi', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'uporabniki');
    await admin.getByRole('button', { name: 'Dodaj uporabnika' }).click();
    const dlg = admin.locator('dialog[open], [role=dialog]');
    await dlg.getByLabel('Ime', { exact: true }).fill('Vabljena');
    await dlg.getByLabel('Priimek').fill('Oseba');
    await dlg.getByLabel('E-naslov').fill('vabljena@urnik-uc.test');
    await dlg.getByLabel('Kategorija').selectOption({ index: 1 });
    await dlg.getByLabel('Enota za bolezni').check();
    await dlg.getByRole('button', { name: 'Ustvari račun' }).click();
    await admin.getByRole('button', { name: 'Zapri', exact: true }).last().click();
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
    await open(user, 'odsotnosti');
    const share = user.locator('.share').first();
    await expect(share).toBeVisible();
    await share.getByRole('button', { name: /Deli/ }).first().click();
    const viber = user.locator('.share-menu a', { hasText: 'Viber' });
    await expect(viber).toBeVisible();
    const href = decodeURIComponent((await viber.getAttribute('href')) ?? '');
    expect(href).toContain('viber://forward?text=');
    expect(href).toContain('#odsotnosti');
  });

  test('preklop Desktop / Mobile pokaže isto aplikacijo v okvirju telefona', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    // The preview bar is a development aid, shown only after the address carried ?preview=1 once.
    await user.goto('/?preview=1');
    await expect(user.locator('.adm-app, .emp-app')).toBeVisible();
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

  test('stanje na 1. 1. 2027: zaposleni vpiše, velja šele po potrditvi administratorja', async ({ browser }) => {
    const user = await as(browser, USERS.trainee);
    await open(user, 'profil');
    await user.locator('input[name=open-leave]').fill('17');
    await user.locator('input[name=open-hours]').fill('12,5');
    await user.getByRole('button', { name: /Oddaj.*v potrditev/ }).click();
    await expect(user.getByText('Čaka potrditev administratorja')).toBeVisible();
    await saved(user);
    // The person cannot write the confirmed balance on their own.
    const st = await user.evaluate(async () => (await fetch('/api/state')).json());
    const me = st.tables.persons.find((p: any) => p.id === 'SPZ01');
    expect(me.openingProposal.leaveDays).toBe(17);
    const forged = await user.evaluate(async (row) => (await fetch('/api/mutate', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ ops: [{ table: 'persons', upsert: [{ ...row, openingBalance: { month: '2027-01', leaveDays: 99, hours: 99 } }] }] }) })).status, me);
    // The server keeps only the fields a person may change, so the forged balance is dropped.
    expect([200, 403]).toContain(forged);
    const still = await user.evaluate(async () => (await fetch('/api/state')).json());
    expect(still.tables.persons.find((p: any) => p.id === 'SPZ01').openingBalance?.leaveDays).not.toBe(99);

    const admin = await as(browser, USERS.admin);
    await open(admin, 'uporabniki');
    const row = admin.locator('.auth-pending li').filter({ hasText: 'Na dan 1. 1. 2027: 17 dni' });
    await row.getByRole('button', { name: 'Potrdi stanje' }).click();
    await saved(admin);
    await reload(user);
    await open(user, 'profil');
    await expect(user.getByText('Potrjeno', { exact: true })).toBeVisible();
    const after = await user.evaluate(async () => (await fetch('/api/state')).json());
    expect(after.tables.persons.find((p: any) => p.id === 'SPZ01').openingBalance).toEqual({ month: '2027-01', leaveDays: 17, hours: 12.5 });
  });

  test('geslo se zamenja v profilu; staro ne deluje več', async ({ browser }) => {
    const user = await as(browser, USERS.editor);
    await open(user, 'profil');
    await user.locator('input[name=pw-current]').fill(PW);
    await user.locator('input[name=pw-new]').fill('Novo-geslo-2027!');
    await user.locator('input[name=pw-again]').fill('Novo-geslo-2027!');
    await user.getByRole('button', { name: 'Spremeni geslo' }).click();
    await expect(user.getByText('Geslo je spremenjeno')).toBeVisible();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await login(page, USERS.editor);
    await expect(page.getByRole('alert')).toBeVisible();
    await login(page, USERS.editor, 'Novo-geslo-2027!');
    await expect(page.locator('.adm-app, .emp-app')).toBeVisible();
    // Back to the shared test password, so the tests that follow can sign in.
    await page.evaluate(async (pw) => { await fetch('/api/password', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ current: 'Novo-geslo-2027!', password: pw }) }); }, PW);
  });
});
