import { expect, test } from '@playwright/test';
import { login, open, PW, USERS } from './helpers';

test.describe('A. Registracija in prijava', () => {
  test('neprijavljen uporabnik vidi samo prijavo, API zavrne dostop', async ({ page, request }) => {
    await page.goto('/#urnik');
    await expect(page.getByRole('heading', { name: 'Prijava' })).toBeVisible();
    await expect(page.locator('.adm-app, .emp-app')).toHaveCount(0);
    expect((await request.get('/api/state')).status()).toBe(401);
  });

  test('prijava z napačnim geslom ne uspe', async ({ page }) => {
    await login(page, USERS.specialist, 'napacno-geslo-1');
    await expect(page.getByRole('alert')).toContainText('E-pošta ali geslo ni pravilno');
    await expect(page.locator('.emp-app')).toHaveCount(0);
  });

  test('prijava z veljavnimi podatki, preusmeritev po vlogi, odjava', async ({ page }) => {
    await login(page, USERS.specialist);
    await expect(page.locator('.emp-app')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Moj urnik', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator('.emp-app')).toBeVisible(); // session survives a reload
    await open(page, 'profil');
    await page.getByRole('button', { name: 'Odjava' }).click();
    await expect(page.getByRole('heading', { name: 'Prijava' })).toBeVisible();
    await login(page, USERS.admin);
    await expect(page.locator('.adm-app')).toBeVisible();
  });

  test('napačno izpolnjena registracija pokaže napake pri poljih', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Ustvari račun' }).click();
    await page.locator('input[name=email]').fill('ni-naslov');
    await page.locator('input[name=password]').fill('kratko');
    await page.getByRole('button', { name: 'Registriraj se' }).click();
    for (const msg of ['Vpiši ime.', 'Vpiši priimek.', 'Vpiši veljaven e-naslov.', 'Geslo naj ima vsaj 8 znakov.', 'Vpiši telefonsko številko', 'Izberi delovno mesto.', 'Izberi vsaj en oddelek.', 'strinjati s pogoji uporabe'])
      await expect(page.getByText(msg).first()).toBeVisible();
  });

  test('uspešna registracija čaka na odobritev; administrator odobri; nov uporabnik se prijavi', async ({ page, browser }) => {
    const email = `nova.${Date.now()}@example.test`;
    await page.goto('/');
    await page.getByRole('button', { name: 'Ustvari račun' }).click();
    await page.locator('input[name=firstName]').fill('Nova');
    await page.locator('input[name=lastName]').fill('Zdravnica');
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=phone]').fill('040 123 456');
    await page.locator('input[name=password]').fill('Geslo1234');
    await page.locator('input[name=passwordConfirm]').fill('Geslo1234');
    await page.locator('select[name=category]').selectOption('specialist');
    await page.locator('input[name=unit-EZB]').check();
    await page.locator('input[name=terms]').check();
    await page.getByRole('button', { name: 'Registriraj se' }).click();
    await expect(page.getByRole('heading', { name: 'Registracija oddana' })).toBeVisible();
    await page.getByRole('button', { name: 'Nazaj na prijavo' }).click();
    await login(page, email, 'Geslo1234');
    await expect(page.getByRole('alert')).toContainText('čaka na odobritev');

    const admin = await (await browser.newContext()).newPage();
    await login(admin, USERS.admin);
    await open(admin, 'uporabniki');
    const row = admin.locator('tr, li, .auth-user').filter({ hasText: 'Nova Zdravnica' }).first();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: /Odobri/ }).click();
    await admin.waitForTimeout(600);

    await login(page, email, 'Geslo1234');
    await expect(page.locator('.emp-app')).toBeVisible();
    expect(PW).toBeTruthy();
  });
});
