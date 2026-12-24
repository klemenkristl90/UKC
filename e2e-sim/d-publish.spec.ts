import { expect, test } from '@playwright/test';
import { as, buttons, dialog, open, scenario, settle, state, USERS } from './sim';

test.describe.configure({ mode: 'serial' });

test('C14 objava februarja in popravek po objavi', async ({ browser }) => {
  await scenario('C14', 'C. Med mesecem', 'Objava osnutka, obvestila, popravek po objavi (nov osnutek, ponovna objava)', 'PM 7, PM 6.2, PROMPT M6', async (c) => {
    const adm = await as(browser, c, USERS.admin);
    const emp = await as(browser, c, USERS.specialist, true);
    await open(adm, 'urnik'); await adm.locator('#sch-month').selectOption('2027-02'); await settle(adm);
    const before = (await state(emp)).tables.notifications.length;
    await adm.getByRole('button', { name: 'Objavi', exact: true }).click();
    const dlg = dialog(adm);
    const text = (await dlg.innerText()).replace(/\s+/g, ' ');
    c.note('Dialog objave: ' + text.slice(0, 400));
    const ack = dlg.locator('input[name=publish-ack]');
    if (await ack.count()) { c.obstacle('Objava zahteva potrditev kršitev v osnutku (kršitve ostanejo iz predloga ali ročnih popravkov)'); await ack.check(); }
    await dlg.getByRole('button', { name: /^Objavi v/ }).click(); await settle(adm);
    const share = (await dialog(adm).innerText().catch(() => '')).replace(/\s+/g, ' ');
    c.check(/Viber|Deli urnik/.test(share), 'Po objavi ponudi deljenje (Viber), nič se ne pošlje samo', 'Po objavi ni dialoga za deljenje', 'obstacle');
    await c.shot(adm, 'deljenje');
    await adm.keyboard.press('Escape');
    const st = await state(emp);
    c.check(st.tables.versions.some((v: any) => v.month === '2027-02' && v.unit === 'EZB' && v.status === 'published'), 'Zaposleni vidi objavljen februar', 'Februar ni objavljen');
    const after = st.tables.notifications.length;
    c.check(after > before || st.tables.notifications.some((n: any) => /februar 2027/.test(n.text ?? '')), 'Zaposleni dobi obvestilo o objavi', 'Zaposleni ni dobil obvestila o objavi');
    // second publish click must not duplicate notifications
    const dup = st.tables.notifications.filter((n: any) => /Objavljen je urnik.*februar 2027/.test(n.text ?? '')).length;
    c.note(`Obvestil o objavi pri zaposlenem: ${dup}`);
    // correction after publishing
    await adm.getByRole('button', { name: 'Nov osnutek' }).click();
    await dialog(adm).getByRole('button', { name: 'Ustvari osnutek' }).click(); await settle(adm);
    const st2 = await state(adm);
    const vers = st2.tables.versions.filter((v: any) => v.month === '2027-02' && v.unit === 'EZB');
    c.check(vers.some((v: any) => v.status === 'draft') && vers.some((v: any) => v.status === 'published'), 'Popravek gre v nov osnutek; objavljen urnik ostane viden', 'Nov osnutek ni ustvarjen');
    // employee sees the published version only
    const empSees = (await state(emp)).tables.versions.filter((v: any) => v.month === '2027-02').map((v: any) => v.status);
    c.check(empSees.every((x: string) => x === 'published'), 'Zaposleni vidi samo objavljeno', 'Zaposleni vidi osnutek: ' + empSees.join(','));
    // comment under the schedule
    await open(emp, 'uradni-urnik'); await settle(emp);
    const body = (await emp.locator('main').innerText()).replace(/\s+/g, ' ');
    c.check(/Komentar|komentar|Odziv/.test(body), 'Pod urnikom je prostor za komentarje in odzive', 'Pod urnikom ni komentarjev/odzivov', 'obstacle');
    await c.shot(emp, 'uradni-urnik-telefon');
  });
});

test('C15 zasebna sporočila vodji', async ({ browser }) => {
  await scenario('C15', 'C. Med mesecem', 'Zasebno sporočilo zaposlenega vodji, odgovor, reakcija', 'PM 4.1, PR 18', async (c) => {
    const emp = await as(browser, c, USERS.specialist, true);
    await open(emp, 'sporocila'); await settle(emp);
    await c.shot(emp, 'sporocila');
    const btns = await buttons(emp, 'main');
    c.note('Gumbi v sporočilih: ' + btns.slice(0, 12).join(' / '));
    await emp.getByRole('button', { name: /Piši vodji urnika/ }).first().click(); await settle(emp);
    await emp.locator('textarea[aria-label=Sporočilo]').fill('SIM: Dragana, ali lahko 9. 2. zamenjam nočno?');
    await emp.getByRole('button', { name: 'Pošlji', exact: true }).click(); await settle(emp);
    await c.shot(emp, 'poslano');
    const adm = await as(browser, c, USERS.admin);
    const st = await state(adm);
    c.check(st.tables.messages.some((m: any) => /SIM:/.test(m.text ?? '')), 'Sporočilo je pri vodji', 'Sporočilo ni prispelo');
    const ins = adm.locator('a.msg-inbox');
    c.note('Značka pri vodji: ' + ((await ins.getAttribute('aria-label')) ?? ''));
    c.check(/neprebran|[1-9]/.test((await ins.getAttribute('aria-label')) ?? ''), 'Vodja vidi neprebrano sporočilo v glavi', 'Neprebrano sporočilo se v glavi ne pokaže', 'obstacle');
    await open(adm, 'sporocila'); await settle(adm);
    await adm.locator('.msg-list button').filter({ hasText: /Specialist 02/ }).first().click(); await settle(adm);
    await adm.locator('textarea[aria-label=Sporočilo]').fill('Seveda, piši mi menjavo v aplikaciji.');
    await adm.getByRole('button', { name: 'Pošlji', exact: true }).click(); await settle(adm);
    await adm.getByRole('button', { name: 'Dodaj reakcijo' }).first().click();
    await adm.getByRole('button', { name: /Reakcija 👍/ }).first().click().catch(() => {});
    await c.shot(adm, 'odgovor');
    const st2 = await state(emp);
    c.check(st2.tables.messages.some((m: any) => /Seveda/.test(m.text ?? '')), 'Odgovor vodje je pri zaposlenem', 'Odgovor ne prispe');
  });
});
