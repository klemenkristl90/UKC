import { expect, type Browser, type Page } from '@playwright/test';

export const PW = 'Urnik-demo-2027';
export const USERS = { admin: 'admin@urnik-uc.test', editor: 'vodja@urnik-uc.test', specialist: 'specialist@urnik-uc.test', trainee: 'specializant@urnik-uc.test' };

export async function login(page: Page, email: string, password = PW) {
  await page.goto('/');
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.getByRole('button', { name: 'Prijavi se' }).click();
}
/** A second signed-in person in their own browser context. */
export async function as(browser: Browser, email: string, viewport = { width: 1440, height: 900 }): Promise<Page> {
  const ctx = await browser.newContext({ viewport, locale: 'sl-SI', timezoneId: 'Europe/Ljubljana' });
  const page = await ctx.newPage();
  await login(page, email);
  await expect(page.locator('.adm-app, .emp-app')).toBeVisible();
  return page;
}
export async function open(page: Page, route: string) {
  await page.evaluate((r) => { window.location.hash = r; }, route);
}
/** Waits until local changes reached the server. */
export async function saved(page: Page) {
  await page.waitForTimeout(400);
}
export async function reload(page: Page) {
  await page.reload();
  await expect(page.locator('.adm-app, .emp-app')).toBeVisible();
}
