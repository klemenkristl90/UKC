import { expect, test } from '@playwright/test';
import { as, open, reload, saved, USERS } from './helpers';

test.describe('B. Uporabniška zahteva', () => {
  test('dopust: uporabnik odda, administrator potrdi, status in urnik se posodobita', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    await open(user, 'zahteve');
    await user.getByRole('button', { name: /Nova zahteva/ }).click();
    await user.locator('select[name=type]').selectOption('leave');
    await user.locator('input[name=from]').fill('2027-01-12');
    await user.locator('input[name=to]').fill('2027-01-13');
    await user.locator('textarea[name=description]').fill('E2E dopust');
    await user.getByRole('button', { name: 'Oddaj zahtevo' }).click();
    await expect(user.getByRole('status')).toContainText('Zahteva je oddana');
    const mine = user.locator('.req-card').filter({ hasText: 'E2E dopust' });
    await expect(mine.locator('.req-status')).toHaveText('Oddano');
    await saved(user);

    const admin = await as(browser, USERS.admin);
    await open(admin, 'zahteve');
    const card = admin.locator('.req-card').filter({ hasText: 'E2E dopust' });
    await expect(card).toContainText('Specialist 02');
    await card.getByRole('button', { name: 'Vzemi v obravnavo' }).click();
    await expect(card.locator('.req-status')).toHaveText('V obravnavi');
    await card.locator('textarea').fill('Odobreno, lep dopust.');
    await card.getByRole('button', { name: 'Potrdi' }).click();
    await expect(admin.getByRole('status')).toContainText('Zahteva je potrjena');
    await saved(admin);

    await reload(user);
    await open(user, 'zahteve');
    const after = user.locator('.req-card').filter({ hasText: 'E2E dopust' });
    await expect(after.locator('.req-status')).toHaveText('Potrjeno');
    await expect(after).toContainText('Odobreno, lep dopust.');
    await expect(after).toContainText('v objavljeni urnik vpisano LD');
    // The schedule itself: both days now carry LD for this person (checked through the API the app uses).
    const state = await user.evaluate(async () => (await fetch('/api/state')).json());
    const days = state.tables.assignments.filter((a: any) => a.personId === 'SPEC02' && ['2027-01-12', '2027-01-13'].includes(a.date)).map((a: any) => `${a.date}:${a.code}`).sort();
    expect(days).toEqual(['2027-01-12:LD', '2027-01-13:LD']);
    // And the person was told in the bell.
    expect(state.tables.notifications.some((n: any) => n.kind === 'request_approved')).toBe(true);
  });

  test('zavrnitev: razlog je obvezen, uporabnik vidi zavrnjeno z odgovorom, urnik ostane', async ({ browser }) => {
    const user = await as(browser, USERS.trainee);
    await open(user, 'zahteve');
    await user.getByRole('button', { name: /Nova zahteva/ }).click();
    await user.locator('select[name=type]').selectOption('education');
    await user.locator('input[name=from]').fill('2027-01-20');
    await user.locator('input[name=to]').fill('2027-01-20');
    await user.locator('textarea[name=description]').fill('E2E tečaj');
    await user.getByRole('button', { name: 'Oddaj zahtevo' }).click();
    await saved(user);
    const before = await user.evaluate(async () => (await fetch('/api/state')).json());
    const dayBefore = before.tables.assignments.filter((a: any) => a.personId === 'SPZ01' && a.date === '2027-01-20').map((a: any) => a.code);

    const admin = await as(browser, USERS.admin);
    await open(admin, 'zahteve');
    const card = admin.locator('.req-card').filter({ hasText: 'E2E tečaj' });
    await card.getByRole('button', { name: 'Zavrni' }).click();
    await expect(admin.getByRole('alert')).toContainText('napiši razlog');
    await card.locator('textarea').fill('Ta dan ni zamenjave.');
    await card.getByRole('button', { name: 'Zavrni' }).click();
    await saved(admin);

    await reload(user);
    await open(user, 'zahteve');
    const after = user.locator('.req-card').filter({ hasText: 'E2E tečaj' });
    await expect(after.locator('.req-status')).toHaveText('Zavrnjeno');
    await expect(after).toContainText('Ta dan ni zamenjave.');
    const state = await user.evaluate(async () => (await fetch('/api/state')).json());
    expect(state.tables.assignments.filter((a: any) => a.personId === 'SPZ01' && a.date === '2027-01-20').map((a: any) => a.code)).toEqual(dayBefore);
  });

  test('osnutek, preklic in napake v obrazcu', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    await open(user, 'zahteve');
    await user.getByRole('button', { name: /Nova zahteva/ }).click();
    await user.locator('select[name=type]').selectOption('hours');
    await user.getByRole('button', { name: 'Oddaj zahtevo' }).click();
    await expect(user.getByText('Vpiši število ur')).toBeVisible();
    await expect(user.getByText('Opiši zahtevo')).toBeVisible();
    await user.locator('input[name=hours]').fill('1,5');
    await user.locator('textarea[name=description]').fill('E2E popravek ur');
    await user.getByRole('button', { name: 'Shrani osnutek' }).click();
    const card = user.locator('.req-card').filter({ hasText: 'E2E popravek ur' });
    await expect(card.locator('.req-status')).toHaveText('Osnutek');
    await card.getByRole('button', { name: 'Prekliči' }).click();
    await expect(card.locator('.req-status')).toHaveText('Preklicano');
  });
});
