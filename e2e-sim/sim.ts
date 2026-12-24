import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';

export const PW = 'Urnik-demo-2027';
export const USERS = { admin: 'admin@urnik-uc.test', editor: 'vodja@urnik-uc.test', specialist: 'specialist@urnik-uc.test', trainee: 'specializant@urnik-uc.test' };
export type Verdict = 'uspelo' | 'z oviro' | 'padlo';
export interface Result { id: string; group: string; title: string; source: string; verdict: Verdict; seconds: number; clicks: number; notes: string[]; findings: string[]; shots: string[]; }
const OUT = 'sim-results';
mkdirSync(`${OUT}/shots`, { recursive: true });
const FILE = `${OUT}/ui.json`;
export const results: Result[] = existsSync(FILE) && process.env.SIM_KEEP ? JSON.parse(readFileSync(FILE, 'utf8')) : [];
export const consoleErrors: { scenario: string; text: string }[] = [];
let current = '';

export class Ctx {
  notes: string[] = []; findings: string[] = []; shots: string[] = []; clicks = 0; verdict: Verdict = 'uspelo';
  pages: Page[] = [];
  constructor(public id: string) {}
  note(t: string) { this.notes.push(t); }
  /** An obstacle: the goal is reachable but with extra steps or an unclear message. */
  obstacle(t: string) { this.findings.push(t); if (this.verdict === 'uspelo') this.verdict = 'z oviro'; }
  /** The goal is not reached or the result is wrong. */
  fail(t: string) { this.findings.push(t); this.verdict = 'padlo'; }
  check(cond: boolean, okNote: string, failText: string, severity: 'obstacle' | 'fail' = 'fail') { if (cond) this.note(okNote); else if (severity === 'fail') this.fail(failText); else this.obstacle(failText); return cond; }
  async shot(page: Page, name: string) { const f = `${OUT}/shots/${this.id}-${name}.png`; await page.screenshot({ path: f }).catch(() => {}); this.shots.push(f); }
}

export async function scenario(id: string, group: string, title: string, source: string, fn: (c: Ctx) => Promise<void>) {
  const c = new Ctx(id); current = id; const t0 = Date.now();
  try { await fn(c); } catch (e: any) { c.fail(`Izjema med simulacijo: ${String(e?.message ?? e).split('\n').slice(0, 3).join(' ').slice(0, 400)}`); for (const [i, p] of c.pages.entries()) await p.screenshot({ path: `${OUT}/shots/${id}-napaka-${i}.png` }).catch(() => {}); }
  for (const p of c.pages) { try { c.clicks += await p.evaluate(() => (window as any).__clicks ?? 0); } catch {} }
  const r: Result = { id, group, title, source, verdict: c.verdict, seconds: Math.round((Date.now() - t0) / 100) / 10, clicks: c.clicks, notes: c.notes, findings: c.findings, shots: c.shots };
  results.push(r); writeFileSync(FILE, JSON.stringify(results, null, 2));
  console.log(`${r.verdict.toUpperCase().padEnd(8)} ${id} ${title} (${r.seconds}s, ${r.clicks} klikov)${r.findings.length ? '\n    ' + r.findings.join('\n    ') : ''}`);
}

export async function login(page: Page, email: string) {
  await page.goto('/');
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(PW);
  await page.getByRole('button', { name: 'Prijavi se' }).click();
  await expect(page.locator('.adm-app, .emp-app')).toBeVisible();
}
export async function as(browser: Browser, c: Ctx, email: string, mobile = false): Promise<Page> {
  const ctx: BrowserContext = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, locale: 'sl-SI', timezoneId: 'Europe/Ljubljana', hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript(() => { (window as any).__clicks = 0; addEventListener('click', () => { (window as any).__clicks += 1; }, true); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => consoleErrors.push({ scenario: current, text: `pageerror: ${e.message}`.slice(0, 300) }));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push({ scenario: current, text: m.text().slice(0, 300) }); });
  await login(page, email);
  c.pages.push(page);
  return page;
}
export const open = (page: Page, route: string) => page.evaluate((r) => { window.location.hash = r; }, route).then(() => page.waitForTimeout(500));
export const state = (page: Page) => page.evaluate(async () => (await fetch('/api/state')).json());
export const settle = (page: Page) => page.waitForTimeout(700);
export const dialog = (page: Page) => page.locator('[role=dialog], dialog[open]');
export async function buttons(page: Page, scope = 'main') { return (await page.locator(`${scope} button`).allInnerTexts()).map((t) => t.trim()).filter(Boolean); }
export function saveJson(name: string, data: unknown) { writeFileSync(`${OUT}/${name}`, JSON.stringify(data, null, 2)); }
