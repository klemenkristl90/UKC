import { expect, test } from '@playwright/test';
import { as, open, USERS } from './helpers';

// Re-checks of findings from wave 1 reports (auth, wishes, platform, schedule) that were marked as fixed.
test.describe('K. Stres: ponovitev najdb iz poročil', () => {
  test('U-01: spodnja vrstica zaposlenega je ena vrstica pri 720, 768, 820 in 1023 px', async ({ browser }) => {
    for (const w of [720, 768, 820, 1023]) {
      const p = await as(browser, USERS.specialist, { width: w, height: 1024 });
      const bar = p.locator('.emp-bar');
      await expect(bar, `vrstica pri ${w}`).toBeVisible();
      expect((await bar.boundingBox())!.height, `višina vrstice pri ${w}`).toBeLessThan(100);
      await p.context().close();
    }
  });

  test('U-02: admin pri 360 px nima vodoravnega preliva na nastavitvah, izvozih, urniku, uporabnikih', async ({ browser }) => {
    const p = await as(browser, USERS.admin, { width: 360, height: 780 });
    const wide: string[] = [];
    for (const r of ['izvozi', 'urnik', 'uporabniki', 'plosca', 'statistika']) {
      await open(p, r); await p.waitForTimeout(350);
      const d = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (d > 2) wide.push(`${r}: ${d}px`);
    }
    expect(wide).toEqual([]);
  });

  // OPEN (S3-06, residual U-02): #nastavitve at 360 px is still 4 px wider than the screen.
  test.fail('U-02b: #nastavitve pri 360 px brez vodoravnega preliva', async ({ browser }) => {
    const p = await as(browser, USERS.admin, { width: 360, height: 780 });
    await open(p, 'nastavitve'); await p.waitForTimeout(400);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });

  test('W-01: tipkanje opombe ne požre omejitve zapisov (200 znakov = manj kot 30 zahtevkov)', async ({ browser }) => {
    const p = await as(browser, USERS.trainee, { width: 390, height: 844 });
    await open(p, 'moj-mesec');
    const pick = p.locator('label.wi-inline select').first();
    const openMonth = pick.locator('option', { hasText: 'odprto' });
    if (await openMonth.count()) await pick.selectOption(await openMonth.first().getAttribute('value') as string);
    const note = p.locator('textarea').first();
    if (!(await note.count())) test.skip(true, 'ni polja za opombo');
    let posts = 0; p.on('request', (r) => { if (r.url().includes('/api/mutate')) posts += 1; });
    await note.click();
    await note.pressSequentially('opomba '.repeat(30).slice(0, 200), { delay: 20 });
    await p.locator('main h2').first().click();
    await p.waitForTimeout(1500);
    expect(posts, 'zahtevkov /api/mutate').toBeLessThan(30);
    expect(await p.getByText(/Preveč sprememb/).count()).toBe(0);
  });

  test('A8: napačno geslo pokaže eno sporočilo', async ({ page }) => {
    await page.goto('/');
    await page.locator('input[name=email]').fill(USERS.specialist);
    await page.locator('input[name=password]').fill('napacno-geslo-1');
    await page.getByRole('button', { name: 'Prijavi se' }).click();
    await page.waitForTimeout(600);
    expect(await page.locator('[role=alert]:visible').count(), 'sporočil o napaki').toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Pozabljeno geslo' }).click();
    const email = page.locator('input[name=email]');
    await email.fill(USERS.specialist);
  });

  // OPEN (A6): double click on Forgot password sends two requests (no busy state).
  test.fail('A6: dvojni klik na »Pozabljeno geslo« pošlje eno prošnjo', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Pozabljeno geslo' }).click();
    await page.locator('input[name=email]').fill(USERS.specialist);
    let n = 0; page.on('request', (r) => { if (r.url().endsWith('/api/forgot')) n += 1; });
    await page.locator('form button[type=submit], form button.pri').first().dblclick();
    await page.waitForTimeout(800);
    expect(n, 'zahtevkov /api/forgot').toBe(1);
  });

  // OPEN (A7): the e-mail from the login form is not carried to Forgot password.
  test.fail('A7: e-naslov se prenese iz prijave v »Pozabljeno geslo«', async ({ page }) => {
    await page.goto('/');
    await page.locator('input[name=email]').fill(USERS.specialist);
    await page.getByRole('button', { name: 'Pozabljeno geslo' }).click();
    expect(await page.locator('input[name=email]').inputValue()).toBe(USERS.specialist);
  });

  // OPEN (A5): there is no show-password toggle on login, reset, forced change. Remove test.fail() once added.
  test.fail('A5: prijava ima gumb »pokaži geslo«', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /pokaži geslo|show password/i })).toBeVisible({ timeout: 1500 });
  });

  test('S-04: admin na telefonu vidi mrežo urnika v prvih ~1000 px', async ({ browser }) => {
    const p = await as(browser, USERS.admin, { width: 390, height: 844 });
    await open(p, 'urnik'); await p.waitForTimeout(600);
    const top = await p.locator('[role=gridcell]').first().evaluate((e) => e.getBoundingClientRect().top + window.scrollY);
    expect(top, 'razdalja do prve celice mreže (px)').toBeLessThan(1000);
  });

  test('P-6/P-1: plača s pokvarjeno vrstico ne podre strani, strežnik vrstico zavrne', async ({ browser }) => {
    const p = await as(browser, USERS.specialist);
    const status = await p.evaluate(async () => (await fetch('/api/mutate', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ ops: [{ table: 'payslips', upsert: [{ id: 'bad9', personId: 'SPEC02', month: '2026-10', gross: null }] }] }) })).status);
    expect(status).toBeGreaterThanOrEqual(400);
    await open(p, 'placa'); await p.waitForTimeout(500);
    await expect(p.getByText('Te strani ni bilo mogoče prikazati')).toHaveCount(0);
    await expect(p.locator('section.pay')).toBeVisible();
  });

  // OPEN (V-14): remember-me is on by default without a hint about shared computers.
  test.fail('V-14: »Zapomni si me« na prijavi je privzeto izklopljeno ali pojasnjeno', async ({ page }) => {
    await page.goto('/');
    const cb = page.locator('input[type=checkbox]').first();
    const on = (await cb.count()) ? await cb.isChecked() : false;
    const hint = /skupn|javn|osebn/i.test(await page.locator('form').innerText());
    expect(on === false || hint, 'zapomni si me vklopljeno brez opozorila').toBe(true);
  });
});
