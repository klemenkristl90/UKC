import { expect, test, type Page } from '@playwright/test';
import { as, open, USERS } from './helpers';

/**
 * Click-through of the whole app: every page, every visible control, as an employee and as the
 * administrator. A finding is a script error, a console error, a change the server refused
 * (the app offered something the person may not do), or a page wider than the screen.
 */
const EMPLOYEE_ROUTES = ['moj-urnik', 'moj-mesec', 'uradni-urnik', 'imenik', 'menjave', 'odsotnosti', 'bolniska', 'statistika', 'placa', 'obvestila', 'profil'];
const ADMIN_ROUTES = ['plosca', 'urnik', 'menjave', 'odsotnosti', 'bolniska', 'statistika', 'uporabniki', 'nastavitve', 'izvozi', 'obvestila', 'moj-urnik', 'moj-mesec', 'uradni-urnik', 'placa', 'profil'];
const SKIP = /odjav|natisni|print|ponastavi demo|google koledar|\.ics|viber|whatsapp|sporočilo|pdf/i;
const MAX_PER_PAGE = 70;

async function crawl(page: Page, routes: string[], findings: string[]) {
  let where = '';
  let clicks = 0;
  let missed = 0;
  page.on('pageerror', (e) => findings.push(`${where}: napaka skripte: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) findings.push(`${where}: konzola: ${m.text().slice(0, 200)}`); });
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('/api/state')) findings.push(`${where}: strežnik je zavrnil ${new URL(r.url()).pathname} (${r.status()})`); });
  page.on('dialog', (d) => { void d.accept(); });

  for (const route of routes) {
    where = route;
    await open(page, route);
    await page.waitForTimeout(250);
    await expect(page.locator('main')).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 2) findings.push(`${route}: stran je širša od zaslona za ${wide}px`);
    if ((await page.locator('main').innerText()).trim().length < 20) findings.push(`${route}: stran je prazna`);

    const controls = 'main button:visible, main summary:visible, main [role=tab]:visible, main select:visible';
    const labels = await page.locator(controls).evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent || e.getAttribute('name') || e.id || '').trim().slice(0, 60)));
    const seen = new Set<string>();
    let done = 0;
    for (let i = 0; i < labels.length && done < MAX_PER_PAGE; i += 1) {
      const label = labels[i];
      if (!label || SKIP.test(label) || seen.has(label)) continue;
      seen.add(label);
      done += 1;
      where = `${route} › ${label}`;
      const el = page.locator(controls).nth(i);
      try {
        if (!(await el.isVisible()) || !(await el.isEnabled())) continue;
        if ((await el.evaluate((e) => e.tagName)) === 'SELECT') {
          const n = await el.locator('option').count();
          for (let o = 0; o < Math.min(n, 4); o += 1) { await el.selectOption({ index: o }).catch(() => undefined); await page.waitForTimeout(40); }
        } else {
          await el.click({ timeout: 1500 });
          clicks += 1;
          await page.waitForTimeout(90);
          // A dialog or panel opened by the click: press its controls too, then close it.
          const inner = page.locator('dialog[open] button:visible, [role=dialog] button:visible');
          const innerLabels = await inner.evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim()));
          for (let k = 0; k < innerLabels.length && k < 12; k += 1) {
            if (!innerLabels[k] || SKIP.test(innerLabels[k]) || /zapri|prekliči|^✕$|^×$/i.test(innerLabels[k])) continue;
            where = `${route} › ${label} › ${innerLabels[k]}`;
            const b = inner.nth(k);
            if (await b.isVisible().catch(() => false) && await b.isEnabled().catch(() => false)) { await b.click({ timeout: 1000 }).catch(() => undefined); clicks += 1; await page.waitForTimeout(60); }
            if (!(await page.locator('dialog[open], [role=dialog]').count())) break;
          }
        }
      } catch { missed += 1; /* the control disappeared after an earlier click: not a finding */ }
      if (await page.locator('.app-toast').count()) { findings.push(`${where}: aplikacija je pokazala napako: ${(await page.locator('.app-toast').innerText()).slice(0, 160)}`); await page.locator('.app-toast button').click().catch(() => undefined); }
      await page.keyboard.press('Escape');
      // Close whatever is still open, so the next control is reachable.
      for (let n = 0; n < 3 && await page.locator('dialog[open], [role=dialog]').count(); n += 1) {
        const close = page.locator('dialog[open] button:visible, [role=dialog] button:visible').filter({ hasText: /zapri|prekliči|^✕$|^×$|razumem/i }).first();
        if (await close.count()) await close.click({ timeout: 800 }).catch(() => undefined); else await page.keyboard.press('Escape');
        await page.waitForTimeout(40);
      }
      if (await page.locator('dialog[open], [role=dialog]').count()) { await page.reload(); await open(page, route); await page.waitForTimeout(200); }
      const hash = await page.evaluate(() => window.location.hash.slice(1));
      if (hash !== route) { await open(page, route); await page.waitForTimeout(120); }
      if (!(await page.locator('main').count())) { findings.push(`${where}: aplikacija se je podrla`); await page.reload(); await open(page, route); }
    }
  }
  console.log(`preklik: ${routes.length} strani, ${clicks} klikov, ${missed} nedosegljivih, ${new Set(findings).size} najdb`);
  expect(clicks, 'premalo klikov, test ne preverja ničesar').toBeGreaterThan(routes.length * 3);
}

for (const [who, email, routes] of [['zaposleni', USERS.specialist, EMPLOYEE_ROUTES], ['specializant', USERS.trainee, EMPLOYEE_ROUTES], ['vodja urnika', USERS.editor, ADMIN_ROUTES], ['administrator', USERS.admin, ADMIN_ROUTES]] as const) {
  test(`Preklik vseh strani in gumbov: ${who}`, async ({ browser }) => {
    test.setTimeout(600_000);
    const page = await as(browser, email);
    const findings: string[] = [];
    await crawl(page, [...routes], findings);
    expect([...new Set(findings)], [...new Set(findings)].join('\n')).toEqual([]);
  });
  test(`Preklik na telefonu: ${who} @mobile`, async ({ browser }) => {
    test.setTimeout(600_000);
    const page = await as(browser, email, { width: 390, height: 844 });
    const findings: string[] = [];
    await crawl(page, [...routes], findings);
    expect([...new Set(findings)], [...new Set(findings)].join('\n')).toEqual([]);
  });
}
