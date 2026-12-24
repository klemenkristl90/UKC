import { expect, test } from '@playwright/test';
import { headCredentials, openAs, ROLE_NAME, type Role } from './k-stress-helpers';

// Stress matrix: 3 roles x phone 390 / desktop 1440 x SL/EN x light/dark. Every page reachable from the navigation:
// no error screen, no script/console error, no refused change, no native dialog, no horizontal overflow, not empty.
const ROLES: Role[] = ['admin', 'head', 'employee'];
const VIEWS = [{ n: 'telefon390', width: 390, height: 844 }, { n: 'namizje1440', width: 1440, height: 900 }];
const CRASH = /Te strani ni bilo mogoče prikazati|This page could not be displayed|Something went wrong|Uncaught/i;
let head: { email: string; password: string };
test.beforeAll(async ({ browser }) => { head = await headCredentials(browser); });

for (const role of ROLES) for (const v of VIEWS) for (const lang of ['sl', 'en'] as const) for (const theme of ['light', 'dark'] as const) {
  test(`${ROLE_NAME[role]} · ${v.n} · ${lang} · ${theme}`, async ({ browser }, info) => {
    info.setTimeout(120_000);
    const page = await openAs(browser, role, { width: v.width, height: v.height, lang, theme, head });
    const findings: string[] = [];
    const soft: string[] = [];
    let where = 'start';
    page.on('pageerror', (e) => findings.push(`${where}: napaka skripte: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) findings.push(`${where}: konzola: ${m.text().slice(0, 160)}`); });
    page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !/\/api\/(state|login)/.test(r.url())) findings.push(`${where}: strežnik ${new URL(r.url()).pathname} ${r.status()}`); });
    page.on('dialog', (d) => { findings.push(`${where}: nativni dialog`); void d.dismiss(); });

    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe(lang);
    const hrefs = await page.locator('a[href^="#"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')!.slice(1)).filter((h) => /^[a-z-]+$/.test(h)))]);
    expect(hrefs.length, 'navigation has links').toBeGreaterThan(3);
    info.annotations.push({ type: 'poti', description: hrefs.join(',') });
    for (const route of hrefs) {
      where = route;
      await page.evaluate((r) => { window.location.hash = r; }, route);
      await page.waitForTimeout(220);
      await expect(page.locator('main')).toBeVisible();
      const text = (await page.locator('main').innerText()).trim();
      if (text.length < 15) findings.push(`${route}: stran je prazna`);
      if (CRASH.test(text)) findings.push(`${route}: prikazan je zaslon z napako`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (wide > 2) findings.push(`${route}: vodoravni preliv ${wide}px`);
      if (lang === 'en') {
        const sl = (text.match(/\b(Moj urnik|Nastavitve|Zaposleni|Odsotnosti|Želje|Urnik|Prijava|Uporabniki|Oddaj)\b/g) ?? []).length;
        if (sl > 2) soft.push(`${route}: ${sl} slovenskih besed v angleškem vmesniku`);
      }
      if (theme === 'dark') {
        const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number));
        if (bg.some((c) => c > 90)) findings.push(`${route}: ozadje v temni temi je svetlo (${bg.join(',')})`);
      }
    }
    // Tap targets on the phone: visible buttons/links of the bottom bar should be >= 40 px.
    if (v.width < 500) {
      const tiny = await page.locator('.emp-bar a:visible, .emp-bar button:visible, .adm-app header button:visible').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.height < 36 || r.width < 36; }).map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30)));
      if (tiny.length) findings.push(`majhni tapni cilji (<36 px): ${tiny.join(' | ')}`);
    }
    if (soft.length) info.annotations.push({ type: 'mehke-najdbe', description: soft.join('\n') });
    if (findings.length) info.annotations.push({ type: 'najdbe', description: findings.join('\n') });
    expect(findings, findings.join('\n')).toEqual([]);
  });
}
