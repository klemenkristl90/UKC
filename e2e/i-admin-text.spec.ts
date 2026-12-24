import { expect, test } from '@playwright/test';
import { as, open, USERS } from './helpers';

test('Napiši v urnik: dvoumno ime vpraša, po izbiri vpiše', async ({ browser }) => {
  const admin = await as(browser, USERS.admin);
  await open(admin, 'urnik');
  await admin.locator('#sch-month').selectOption('2027-01');
  const btn = admin.getByRole('button', { name: /Napiši v urnik/ });
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  const dlg = admin.locator('[role=dialog]');
  await dlg.locator('textarea').fill('Specialist dopust 6.');
  await dlg.getByRole('button', { name: /Preberi besedilo/ }).click();
  await expect(dlg.getByText('Katera oseba?')).toBeVisible();
  await expect(dlg.getByRole('button', { name: /Vpiši v urnik/ })).toBeDisabled();
  await dlg.locator('.ai-step button').first().click();
  await expect(dlg.getByRole('button', { name: /Vpiši v urnik \(1\)/ })).toBeEnabled();
  await admin.screenshot({ path: 'test-results/admin-text.png' });
  await dlg.getByRole('button', { name: /Vpiši v urnik/ }).click();
  await expect(admin.locator('[role=dialog]')).toHaveCount(0);
  await expect(admin.getByText(/Vpisanih celic: 1/)).toBeVisible();
});
