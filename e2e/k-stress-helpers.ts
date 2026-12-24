import { expect, type Browser, type Page } from '@playwright/test';
import { login, PW, USERS } from './helpers';

export type Role = 'admin' | 'head' | 'employee';
export const ROLE_NAME: Record<Role, string> = { admin: 'Vodja urnika', head: 'Vodja UC', employee: 'Zaposleni' };

/** The Vodja UC account has no demo password: the administrator sets a starting one, the person changes it (all through the API). */
export async function headCredentials(browser: Browser): Promise<{ email: string; password: string }> {
  const final = { email: 'vodja.uc@primer.si', password: 'Novo-geslo-456' };
  {
    const c0 = await browser.newContext(); const p0 = await c0.newPage(); await p0.goto('/');
    const s0 = await p0.evaluate(async (f) => (await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify(f) })).status, final);
    await c0.close();
    if (s0 === 200) return final;
  }
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, USERS.admin);
  await expect(page.locator('.adm-app, .emp-app')).toBeVisible();
  const email = 'pred01@demo.invalid';
  const ok = await page.evaluate(async (e) => {
    const h = { 'content-type': 'application/json', 'x-uc': '1' };
    const st = await (await fetch('/api/state')).json();
    const acc = st.tables.accounts.find((a: any) => a.email === e);
    const r = await fetch('/api/temp-password', { method: 'POST', headers: h, body: JSON.stringify({ accountId: acc.id, password: 'Zacetno-geslo-1' }) });
    return r.status;
  }, email);
  expect(ok).toBe(200);
  await ctx.close();
  const c2 = await browser.newContext();
  const p2 = await c2.newPage();
  await p2.goto('/');
  const st = await p2.evaluate(async (e) => {
    const h = { 'content-type': 'application/json', 'x-uc': '1' };
    const l = await fetch('/api/login', { method: 'POST', headers: h, body: JSON.stringify({ email: e, password: 'Zacetno-geslo-1' }) });
    const c = await fetch('/api/password', { method: 'POST', headers: h, body: JSON.stringify({ current: 'Zacetno-geslo-1', password: 'Novo-geslo-456', passwordConfirm: 'Novo-geslo-456', email: 'vodja.uc@primer.si' }) });
    return [l.status, c.status];
  }, email);
  expect(st).toEqual([200, 200]);
  await c2.close();
  return { email: 'vodja.uc@primer.si', password: 'Novo-geslo-456' };
}

export async function openAs(browser: Browser, role: Role, o: { width: number; height: number; lang?: 'sl' | 'en'; theme?: 'light' | 'dark'; head?: { email: string; password: string } }): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: o.width, height: o.height }, locale: o.lang === 'en' ? 'en-GB' : 'sl-SI', timezoneId: 'Europe/Ljubljana', hasTouch: o.width < 500, isMobile: o.width < 500 });
  await ctx.addInitScript((p) => { try { localStorage.setItem('ukc-prefs-v1', JSON.stringify(p)); } catch { /* ignore */ } }, { theme: o.theme ?? 'light', lang: o.lang ?? 'sl' });
  const page = await ctx.newPage();
  await page.goto('/');
  const email = role === 'admin' ? USERS.admin : role === 'head' ? o.head!.email : USERS.specialist;
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(role === 'head' ? o.head!.password : PW);
  await page.locator('form button[type=submit], form button.pri').first().click();
  await expect(page.locator('.adm-app, .emp-app')).toBeVisible({ timeout: 15_000 });
  return page;
}
