import { expect, test } from '@playwright/test';
import { login, open, USERS } from './helpers';

test('AI vnos želja: besedilo vpiše želje v koledar in jih je mogoče razveljaviti', async ({ page }) => {
  await login(page, USERS.specialist);
  await expect(page.locator('.emp-app')).toBeVisible();
  await open(page, 'moj-mesec');
  // Earlier tests may have published the month this page opens on: move to a month that still collects wishes.
  const monthPick = page.locator('label.wi-inline select').first();
  const openMonths = monthPick.locator('option', { hasText: 'odprto' });
  if (await openMonths.count()) {
    const openMonth = await openMonths.first().getAttribute('value');
    if (openMonth && (await monthPick.inputValue()) !== openMonth) await monthPick.selectOption(openMonth);
  }
  const unlock = page.getByRole('button', { name: 'Odkleni in uredi' });
  if (await unlock.isVisible()) await unlock.click();
  const panel = page.locator('.ai-panel');
  // In a full run the schedule test publishes the only month that collects wishes; the panel is then rightly hidden.
  test.skip(!(await openMonths.count()) && !(await panel.isVisible()), 'no month collects wishes after the schedule tests');
  await expect(panel).toBeVisible();
  await panel.locator('textarea').fill('Dopust od 10. do 12.\nne morem 20.\nkaj pa torta');
  await panel.getByRole('button', { name: /Zaženi/ }).click();
  await expect(panel.locator('.ai-step.ai-ok')).toHaveCount(2, { timeout: 8000 });
  await expect(panel.getByText('Vpisano: 4 dni')).toBeVisible();
  await expect(panel.getByText('»kaj pa torta«')).toBeVisible();
  await page.screenshot({ path: 'test-results/ai-wishes.png' });
  await panel.getByRole('button', { name: 'Razveljavi vse' }).click();
  await expect(panel.locator('.ai-step')).toHaveCount(0);
  // Leave never lands on a Saturday, Sunday or holiday: every weekend day is skipped with an explanation.
  await panel.locator('textarea').fill('Dopust ob vikendih');
  await panel.getByRole('button', { name: /Zaženi/ }).click();
  await expect(panel.getByText('Dopusta ni mogoče vpisati na soboto, nedeljo ali praznik.')).toBeVisible({ timeout: 8000 });
  await expect(panel.locator('.ai-step.ai-ok')).toHaveCount(0);
});
