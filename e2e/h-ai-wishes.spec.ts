import { expect, test } from '@playwright/test';
import { login, open, USERS } from './helpers';

test('AI vnos želja: besedilo vpiše želje v koledar in jih je mogoče razveljaviti', async ({ page }) => {
  await login(page, USERS.specialist);
  await expect(page.locator('.emp-app')).toBeVisible();
  await open(page, 'moj-mesec');
  const unlock = page.getByRole('button', { name: 'Odkleni in uredi' });
  if (await unlock.isVisible()) await unlock.click();
  const panel = page.locator('.ai-panel');
  await expect(panel).toBeVisible();
  await panel.locator('textarea').fill('Dopust od 10. do 12.\nne morem 20.\nkaj pa torta');
  await panel.getByRole('button', { name: /Zaženi/ }).click();
  await expect(panel.locator('.ai-step.ai-ok')).toHaveCount(2, { timeout: 8000 });
  await expect(panel.getByText('Vpisano: 4 dni')).toBeVisible();
  await expect(panel.getByText('»kaj pa torta«')).toBeVisible();
  await page.screenshot({ path: 'test-results/ai-wishes.png' });
  await panel.getByRole('button', { name: 'Razveljavi vse' }).click();
  await expect(panel.locator('.ai-step')).toHaveCount(0);
});
