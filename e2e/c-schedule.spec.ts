import { expect, test, type Page } from '@playwright/test';
import { as, open, saved, USERS } from './helpers';

const state = (page: Page) => page.evaluate(async () => (await fetch('/api/state')).json());
const dialog = (page: Page) => page.locator('[role=dialog], dialog[open]');
async function type(page: Page, r: number, c: number, code: string) {
  await page.locator(`[role=gridcell][data-r="${r}"][data-c="${c}"]`).click();
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
}
const cell = (page: Page, r: number, c: number) => page.locator(`[role=gridcell][data-r="${r}"][data-c="${c}"]`);

test.describe('C. Urnik', () => {
  test('vpis proti želji zahteva potrditev; po potrditvi celica ostane označena', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'urnik');
    await admin.locator('#sch-month').selectOption('2027-01');
    const wished = admin.locator('td.sch-w-no[title*="ne nočne"]').first();
    await wished.scrollIntoViewIfNeeded();
    const marked = await admin.locator('td.sch-over').count();
    // A day shift agrees with "no nights": no question.
    await wished.click(); await admin.keyboard.type('BD1'); await admin.keyboard.press('Enter');
    await expect(dialog(admin)).toHaveCount(0);
    await admin.keyboard.press('Control+z');
    // A night shift goes against it: the dialog names the wish; cancelling changes nothing.
    await wished.click(); await admin.keyboard.type('BN1'); await admin.keyboard.press('Enter');
    await expect(dialog(admin)).toContainText('Zaposleni je ta dan označil v željah');
    await expect(dialog(admin)).toContainText('ne nočne');
    await dialog(admin).getByRole('button', { name: 'Prekliči' }).click();
    await expect(admin.locator('td.sch-over')).toHaveCount(marked);
    await wished.click(); await admin.keyboard.type('BN1'); await admin.keyboard.press('Enter');
    await dialog(admin).getByRole('button', { name: 'Da, vpiši mimo želje' }).click();
    await expect(admin.locator('td.sch-over')).toHaveCount(marked + 1);
    await saved(admin);
    const rows = (await state(admin)).tables.assignments as { wishOverride?: { by: string } }[];
    expect(rows.filter((a) => a.wishOverride).length).toBe(1);
    // Absences from submitted wishes in one click, and the proposal explains its three steps.
    await admin.getByRole('button', { name: 'Vpiši želje' }).click();
    await expect(dialog(admin)).toContainText('odsotnosti iz oddanih želja');
    await dialog(admin).getByRole('button', { name: 'Prekliči' }).click();
    await admin.getByRole('button', { name: /Predlog po željah/ }).click();
    await expect(dialog(admin)).toContainText('Obvezna zasedenost');
    await expect(dialog(admin)).toContainText('Saldo');
    await dialog(admin).getByRole('button', { name: 'Prekliči' }).click();
    // Leave the month as it was for the tests that follow.
    await admin.getByRole('button', { name: 'Izbriši osnutek' }).click();
    await dialog(admin).getByRole('button', { name: 'Izbriši osnutek' }).click();
    await saved(admin);
    await admin.context().close();
  });

  test('administrator ustvari izmeno, jo uredi, dobi opozorilo o konfliktu, shrani osnutek in objavi; uporabnik jo vidi', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'urnik');
    await admin.locator('#sch-month').selectOption('2027-02');
    await expect(admin.locator('main h2')).toContainText('februar 2027');

    // Row 1 is Specialist 02 in the anonymised seed (the signed-in test user below).
    const who = (await admin.locator('table.grid tbody tr').filter({ has: cell(admin, 1, 0) }).locator('th').first().innerText()).trim();
    expect(who).toContain('Specialist 02');

    // Create, then edit the same cell.
    await type(admin, 1, 1, 'BD1');
    await expect(cell(admin, 1, 1)).toContainText('BD1');
    await type(admin, 1, 1, 'BD2');
    await expect(cell(admin, 1, 1)).toContainText('BD2');

    // Conflict: a day shift right after a night shift breaks the rest rule.
    await type(admin, 1, 8, 'BN1');
    await type(admin, 1, 9, 'BD1');
    await expect(admin.locator('main').getByText(/kršit/i).first()).toBeVisible();
    await saved(admin);

    // Draft is saved on the server and employees do not see it.
    const user = await as(browser, USERS.specialist);
    let seen = await state(user);
    expect(seen.tables.versions.some((v: any) => v.month === '2027-02')).toBe(false);
    const draft = (await state(admin)).tables.versions.find((v: any) => v.month === '2027-02' && v.unit === 'EZB');
    expect(draft.status).toBe('draft');
    expect((await state(admin)).tables.assignments.some((a: any) => a.versionId === draft.id && a.personId === 'SPEC02' && a.date === '2027-02-02' && a.code === 'BD2')).toBe(true);

    // Publishing with violations needs an explicit confirmation.
    await admin.getByRole('button', { name: 'Objavi', exact: true }).click();
    const publish = dialog(admin).getByRole('button', { name: /^Objavi v/ });
    await expect(publish).toBeDisabled();
    await dialog(admin).locator('input[name=publish-ack]').check();
    await publish.click();
    // After publishing the share dialog offers the message for Viber; nothing is sent from here.
    await expect(dialog(admin)).toContainText('Deli urnik');
    await admin.keyboard.press('Escape');
    await expect(dialog(admin)).toHaveCount(0);
    await saved(admin);

    // The employee sees the published shift, gets a notification, and the version is locked for them.
    seen = await state(user);
    const pub = seen.tables.versions.find((v: any) => v.month === '2027-02' && v.unit === 'EZB');
    expect(pub.status).toBe('published');
    expect(seen.tables.assignments.some((a: any) => a.versionId === pub.id && a.personId === 'SPEC02' && a.date === '2027-02-02' && a.code === 'BD2')).toBe(true);
    await user.reload();
    await open(user, 'uradni-urnik');
    await user.locator('#off-month').selectOption('2027-02');
    await expect(user.locator('main')).toContainText('BD2');
    await open(user, 'obvestila');
    await expect(user.getByText(/Objavljen je urnik.*februar 2027/).first()).toBeVisible();
    const refused = await user.evaluate(async (id) => (await fetch('/api/mutate', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ ops: [{ table: 'assignments', upsert: [{ id: 'x1', versionId: id, personId: 'SPEC02', date: '2027-02-03', code: 'BD1' }] }] }) })).status, pub.id);
    expect(refused).toBe(403);

    // The audit trail has the confirmation of the violations.
    expect((await state(admin)).tables.audit.some((a: any) => a.action === 'schedule.published_with_violations')).toBe(true);
  });

  test('pogledi Mesec, Teden, Dan in nov osnutek iz objavljenega urnika', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'urnik');
    await admin.locator('#sch-month').selectOption('2027-01');
    const days = () => admin.locator('[role=gridcell][data-r="0"]').count();
    expect(await days()).toBe(31);
    await admin.getByRole('button', { name: 'Teden', exact: true }).click();
    expect(await days()).toBeLessThanOrEqual(7);
    await admin.getByRole('button', { name: 'Dan', exact: true }).click();
    expect(await days()).toBe(1);
    await admin.getByRole('button', { name: 'Naslednji dan' }).click();
    expect(await days()).toBe(1);
    await admin.getByRole('button', { name: 'Mesec', exact: true }).click();
    expect(await days()).toBe(31);

    // A published month is locked: changes go into a new draft copied from it.
    await admin.getByRole('button', { name: 'Nov osnutek' }).click();
    await dialog(admin).getByRole('button', { name: 'Ustvari osnutek' }).click();
    await saved(admin);
    const st = await state(admin);
    const versions = st.tables.versions.filter((v: any) => v.month === '2027-01' && v.unit === 'EZB');
    expect(versions.some((v: any) => v.status === 'draft')).toBe(true);
    expect(versions.some((v: any) => v.status === 'published')).toBe(true);
  });

  test('administrator vpiše »ure drugje«: saldo osebe se popravi, oseba sama jih vidi, drugi ne', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'urnik');
    await admin.locator('#sch-month').selectOption('2027-01');
    const row = admin.locator('tr', { has: admin.locator('button.sch-name') }).first();
    const balance = async () => Number((await row.locator('td.sum.p0').innerText()).replace('*', '').replace('+', ''));
    const before = await balance();
    await row.locator('button.sch-name').click();
    const panel = admin.locator('aside.sch-drawer');
    await panel.locator('#sch-else-h').fill('500');
    await expect(panel.getByRole('button', { name: 'Shrani ure drugje' })).toBeDisabled();
    await panel.locator('#sch-else-h').fill('40');
    await panel.getByLabel('Opomba k uram drugje').fill('Kroženje, preizkus');
    await panel.getByRole('button', { name: 'Shrani ure drugje' }).click();
    await saved(admin);
    await expect(panel.locator('.kv').first()).toContainText('Ure drugje (kroženje)');
    expect(await balance()).toBe(before + 40);
    await expect(row.locator('td.sum.p0')).toContainText('*');
    const rows = (await state(admin)).tables.timeAdjustments as { personId: string; hours: number; id: string }[];
    expect(rows).toHaveLength(1);
    // Somebody else never receives the row.
    const other = await as(browser, USERS.specialist);
    const theirs = ((await state(other)).tables.timeAdjustments ?? []) as { personId: string }[];
    const me = (await state(other)).me.personId;
    expect(theirs.filter((r) => r.personId !== me)).toHaveLength(0);
    // Back to 0 removes the row again.
    await panel.locator('#sch-else-h').fill('0');
    await panel.getByLabel('Opomba k uram drugje').fill('');
    await panel.getByRole('button', { name: 'Shrani ure drugje' }).click();
    await saved(admin);
    expect(await balance()).toBe(before);
    expect((await state(admin)).tables.timeAdjustments).toHaveLength(0);
    await admin.context().close(); await other.context().close();
  });

  test('urnik na telefonu: uporabnik vidi svoj in uradni urnik @mobile', async ({ browser }) => {
    const user = await as(browser, USERS.specialist, { width: 390, height: 844 });
    await expect(user.getByRole('heading', { name: 'Moj urnik', exact: true })).toBeVisible();
    await expect(user.locator('.emp-bar')).toBeVisible();
    await open(user, 'uradni-urnik');
    await expect(user.getByRole('heading', { name: 'Uradni urnik' })).toBeVisible();
    expect(await user.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);
    const admin = await as(browser, USERS.admin, { width: 390, height: 844 });
    await open(admin, 'urnik');
    await expect(admin.locator('main h2')).toContainText('Urnik');
    expect(await admin.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);
  });

  test('izbrana celica pozno v mesecu ne sesuje pogleda Dan in Teden', async ({ browser }) => {
    const admin = await as(browser, USERS.admin);
    await open(admin, 'urnik');
    await cell(admin, 2, 15).click();
    await admin.getByRole('button', { name: 'Dan', exact: true }).click();
    await expect(admin.locator('main h2')).toContainText('Urnik');
    await admin.getByRole('button', { name: 'Mesec', exact: true }).click();
    await cell(admin, 2, 20).click();
    await admin.getByRole('button', { name: 'Teden', exact: true }).click();
    await expect(admin.locator('table.grid')).toBeVisible();
  });
});
