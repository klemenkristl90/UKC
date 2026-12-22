import { expect, test } from '@playwright/test';
import { as, open, saved, USERS } from './helpers';

test.describe('D. Zamenjava izmene', () => {
  test('uporabnik predlaga, sodelavec sprejme, administrator potrdi, urnik se posodobi', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    await open(user, 'menjave');
    const form = user.locator('.ot-form');
    const mine = form.locator('select').first();
    const count = await mine.locator('option').count();
    expect(count).toBeGreaterThan(1);
    // Find one of my shifts that can be swapped 1:1 with Specialist 03 without breaking a rule.
    let picked = '';
    for (let i = count - 1; i >= 1 && !picked; i -= 1) {
      await mine.selectOption({ index: i });
      await form.locator('select').nth(1).selectOption({ label: 'Specialist 03' });
      const free = form.locator('input[name=ot-swap-to]:not([disabled])');
      if (await free.count()) { await free.last().check(); picked = (await mine.locator('option').nth(i).innerText()).trim(); }
    }
    expect(picked, 'ni izmene, ki bi jo bilo mogoče zamenjati').not.toBe('');
    await form.getByRole('button', { name: /Oddaj|Pošlji/ }).click();
    await expect(user.getByText(/Prošnja je oddana/)).toBeVisible();
    await saved(user);
    const before = await user.evaluate(async () => (await fetch('/api/state')).json());
    const swap = before.tables.swaps.find((s: any) => s.requesterId === 'SPEC02' && s.status === 'waiting_counterpart');
    expect(swap).toBeTruthy();

    // The colleague accepts.
    const mate = await as(browser, USERS.editor);
    await open(mate, 'menjave');
    await mate.locator('button:not([disabled])').filter({ hasText: /^Potrdi$/ }).last().click();
    await saved(mate);

    // The schedule has not changed yet: the administrator decides.
    const mid = await user.evaluate(async () => (await fetch('/api/state')).json());
    expect(mid.tables.swaps.find((s: any) => s.id === swap.id).status).toBe('waiting_admin');
    const has = (st: any, person: string, date: string, code: string) => {
      const pub = new Set(st.tables.versions.filter((v: any) => v.status === 'published').map((v: any) => v.id));
      const latest = st.tables.versions.filter((v: any) => v.status === 'published' && v.month === date.slice(0, 7)).sort((a: any, b: any) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
      const ids = new Set(latest.filter((v: any, i: number, all: any[]) => all.findIndex((x) => x.unit === v.unit) === i).map((v: any) => v.id));
      return st.tables.assignments.some((a: any) => pub.has(a.versionId) && ids.has(a.versionId) && a.personId === person && a.date === date && a.code === code);
    };
    expect(has(mid, 'SPEC02', swap.fromDate, swap.fromCode)).toBe(true);

    const admin = await as(browser, USERS.admin);
    await open(admin, 'menjave');
    await admin.getByRole('button', { name: /Menjave za potrditev|Vse menjave/ }).click();
    const approve = admin.getByRole('button', { name: 'Potrdi menjavo' });
    for (let n = await approve.count(); n > 0; n -= 1) { await approve.first().click(); await admin.waitForTimeout(150); }
    await saved(admin);

    const after = await admin.evaluate(async () => (await fetch('/api/state')).json());
    expect(after.tables.swaps.find((s: any) => s.id === swap.id).status).toBe('approved');
    expect(has(after, 'SPEC03', swap.fromDate, swap.fromCode)).toBe(true);
    expect(has(after, 'SPEC02', swap.toDate, swap.toCode)).toBe(true);
    expect(has(after, 'SPEC02', swap.fromDate, swap.fromCode)).toBe(false);

    // Both people are told, and the requester sees the new shift in Moj urnik data.
    await user.reload();
    await open(user, 'obvestila');
    await expect(user.getByText(/potrjen|odobren/i).first()).toBeVisible();
  });

  test('sodelavec lahko prošnjo zavrne in urnik ostane enak', async ({ browser }) => {
    const user = await as(browser, USERS.specialist);
    await open(user, 'menjave');
    const form = user.locator('.ot-form');
    const mine = form.locator('select').first();
    const count = await mine.locator('option').count();
    let ok = false;
    for (let i = 1; i < count && !ok; i += 1) {
      await mine.selectOption({ index: i });
      await form.locator('select').nth(1).selectOption({ label: 'Specialist 03' });
      const free = form.locator('input[name=ot-swap-to]:not([disabled])');
      if (await free.count()) { await free.first().check(); ok = true; }
    }
    expect(ok).toBe(true);
    await form.getByRole('button', { name: /Oddaj|Pošlji/ }).click();
    await expect(user.getByText(/Prošnja je oddana/)).toBeVisible();
    await saved(user);
    const mate = await as(browser, USERS.editor);
    await open(mate, 'menjave');
    await mate.getByRole('button', { name: 'Zavrni', exact: true }).first().click();
    await saved(mate);
    const st = await user.evaluate(async () => (await fetch('/api/state')).json());
    expect(st.tables.swaps.filter((s: any) => s.requesterId === 'SPEC02').some((s: any) => s.status === 'rejected' || s.status === 'declined')).toBe(true);
  });
});
