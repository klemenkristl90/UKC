import { expect, test } from '@playwright/test';
import { as, open, saved, USERS } from './helpers';

const num = (s: string | null) => Number((s ?? '').replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
async function tile(page: import('@playwright/test').Page, label: string) {
  return num(await page.locator('.ts-tiles > div').filter({ hasText: label }).locator('dd').innerText());
}

test.describe('E. Ure in plača', () => {
  test('normirane, opravljene, redne ure, nadure in dodatki se seštejejo pravilno', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    await open(user, 'ure');
    await user.getByLabel('Mesec').selectOption('2026-12');
    const norm = await tile(user, 'Normirane ure');
    const worked = await tile(user, 'Dejansko opravljene');
    const regular = await tile(user, 'Redne ure');
    const overtime = await tile(user, 'Nadure');
    const absences = await tile(user, 'Odsotnosti');
    const diff = await tile(user, 'Razlika do norme');
    // December 2026: 23 working days minus Christmas (Fri 25. 12.) = 22 days x 8 h.
    expect(norm).toBe(176);
    expect(worked).toBeGreaterThan(0);
    expect(regular + overtime).toBeCloseTo(worked, 1);
    expect(diff).toBeCloseTo(worked + absences - norm, 1);
    expect(overtime).toBeCloseTo(Math.max(0, worked + absences - norm), 1);
    // Pay lines: every amount = hours x rate, and the total is their sum.
    const rows = await user.locator('.ts-pay tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent ?? '')));
    expect(rows.length).toBeGreaterThan(1);
    let sum = 0;
    for (const [, hours, rate, amount] of rows) { expect(num(amount)).toBeCloseTo(num(hours) * num(rate), 1); sum += num(amount); }
    expect(num(await user.locator('.ts-pay tfoot td').last().innerText())).toBeCloseTo(sum, 1);
    await expect(user.getByText('informativni izračun')).toBeVisible();
    // Base line uses the specialist rate of the seed (24 EUR) and the regular hours.
    expect(num(rows[0][1])).toBe(regular);
    expect(num(rows[0][2])).toBe(24);
  });

  test('administrator popravi ure, spremeni postavko, potrdi mesec in izvozi CSV', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'ure');
    await admin.getByLabel('Mesec').selectOption('2027-01');
    await admin.getByRole('button', { name: 'Specialist 05', exact: true }).click();
    const before = await tile(admin, 'Dejansko opravljene');
    await admin.locator('input[name=adj-hours]').fill('2,5');
    await admin.locator('input[name=adj-note]').fill('E2E podaljšana izmena');
    await admin.getByRole('button', { name: 'Dodaj popravek' }).click();
    expect(await tile(admin, 'Dejansko opravljene')).toBeCloseTo(before + 2.5, 1);

    await admin.locator('.ts-rates summary').click();
    await admin.locator('input[name=rate-specialist]').fill('30');
    await admin.getByRole('button', { name: 'Shrani postavke' }).click();
    expect(num(await admin.locator('.ts-pay tbody tr').first().locator('td').nth(1).innerText())).toBe(30);

    const download = admin.waitForEvent('download');
    await admin.getByRole('button', { name: 'Izvozi CSV' }).click();
    const file = await (await download).path();
    const csv = (await import('node:fs')).readFileSync(file, 'utf8');
    expect(csv).toContain('Normirane ure');
    expect(csv).toContain('"Specialist 05"');

    await admin.getByRole('button', { name: 'Potrdi mesec' }).click();
    await expect(admin.getByText(/mesec potrjen/)).toBeVisible();
    await expect(admin.locator('input[name=adj-hours]')).toHaveCount(0); // corrections are closed
    await saved(admin);

    // The person sees the correction and the new rate; it is their own data only.
    const user = await as(browser, 'specialist@urnik-uc.test');
    const state = await user.evaluate(async () => (await fetch('/api/state')).json());
    expect(state.tables.timeAdjustments.every((a: any) => a.personId === 'SPEC02')).toBe(true);
    expect(state.tables.payRates[0].hourly.specialist).toBe(30);
    expect(state.tables.monthConfirmations.some((c: any) => c.month === '2027-01')).toBe(true);
  });
});
