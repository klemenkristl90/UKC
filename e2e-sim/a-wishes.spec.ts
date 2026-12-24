import { expect, test } from '@playwright/test';
import { as, buttons, open, scenario, settle, state, USERS } from './sim';

test.describe.configure({ mode: 'serial' });

test('A1 zaposleni odda želje na telefonu', async ({ browser }) => {
  await scenario('A1', 'A. Zbiranje želja', 'Zaposleni odda želje na telefonu v dveh minutah', 'PROMPT M2, PM 1.1 in 1.7', async (c) => {
    const p = await as(browser, c, USERS.trainee, true);
    await open(p, 'moj-mesec');
    const panel = p.locator('.ai-panel');
    await panel.locator('textarea').fill('Dopust 16. do 18.\nne morem 4.\nbrez noči 22.');
    await panel.getByRole('button', { name: /Zaženi/ }).click();
    await p.waitForTimeout(2500);
    const done = (await panel.innerText()).replace(/\s+/g, ' ');
    c.check(/Vpisano: \d+ dni/.test(done), `Besedilo vpisano: ${done.match(/Vpisano: \d+ dni?/)?.[0]}`, 'Besedilo se ni vpisalo v koledar');
    const counter = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
    const m = counter.match(/(\d+)\s*izmen po 12 h do polne obveze/);
    c.check(!!m, `Števec obveze: manjka ${m?.[1]} izmen`, 'Števec obveze ni viden na telefonu');
    await c.shot(p, 'telefon-moj-mesec');
    await p.getByRole('button', { name: /^(Oddaj želje|Oddaj)$/ }).first().click();
    await settle(p);
    const st = await state(p);
    const sub = st.tables.wishSubmissions.find((s: any) => s.personId === 'SPZ01' && s.month === '2027-02');
    c.check(sub?.status === 'submitted', 'Oddano; status na strežniku: oddano', 'Oddaja ni na strežniku');
    const w = st.tables.wishes.filter((x: any) => x.personId === 'SPZ01' && x.date.startsWith('2027-02')).map((x: any) => `${x.type}:${+x.date.slice(8)}`);
    c.note(`Želje v bazi: ${w.join(', ')}`);
    c.check(w.some((x: string) => x.startsWith('LD:16')) && w.includes('X:4'), 'Dopust 16.–18. (delovni dnevi) in X 4. vpisani', 'Želje v bazi ne ustrezajo besedilu');
    // 16. 2. 2027 is Tuesday, 17. Wed, 18. Thu
    c.check(!w.includes('LD:20'), 'Dopust ni na vikendu', 'Dopust na vikendu');
    await expect(p.getByText(/Oddano/).first()).toBeVisible();
  });
});

test('A5 opomnik vsem, ki niso oddali (dvojni klik)', async ({ browser }) => {
  await scenario('A5', 'A. Zbiranje želja', 'Plošča: kdo ni oddal, »Opomni vse« dvakrat', 'PROMPT M3, PM 1.10', async (c) => {
    const a = await as(browser, c, USERS.admin);
    await open(a, 'plosca');
    const txt = await a.locator('main').innerText();
    const m = txt.match(/oddanih želja: (\d+) od (\d+)/);
    c.note(`Plošča: oddanih ${m?.[1]} od ${m?.[2]}`);
    const before = (await state(a)).tables.notifications.length;
    const btn = a.getByRole('button', { name: /Opomni vse/ });
    await btn.click(); await settle(a);
    const mid = (await state(a)).tables.notifications.length;
    await a.screenshot({ path: 'sim-results/shots/A5-ploscha.png' });
    const again = a.getByRole('button', { name: /Opomni vse/ });
    if (await again.count()) { await again.first().click({ trial: false }).catch(() => {}); await settle(a); }
    const after = (await state(a)).tables.notifications.length;
    c.note(`Obvestila: pred ${before}, po 1. kliku ${mid}, po 2. kliku ${after}`);
    c.check(mid > before, 'Prvi klik ustvari opomnike', 'Opomnik ni bil poslan nikomur');
    c.check(after === mid, 'Drugi klik ne podvoji opomnikov', `Drugi klik je ustvaril še ${after - mid} obvestil (podvajanje)`);
    const t2 = await a.locator('main').innerText();
    c.check(/Zadnji opomnik za februar 2027/.test(t2), 'Plošča pove, da je opomnik poslan', 'Plošča ne pokaže, da je opomnik poslan', 'obstacle');
    // the unsubmitted person is told, once
    const mate = await as(browser, c, USERS.editor);
    const mine = (await state(mate)).tables.notifications.filter((n: any) => /opomnik|rok/i.test(n.text ?? '') && /želj/i.test(n.text ?? ''));
    c.note(`Obvestil o željah pri »vodja@« po dveh klikih: ${mine.length}`);
  });
});

test('A6 zaupna opomba pri željah', async ({ browser }) => {
  await scenario('A6', 'A. Zbiranje želja', 'Zaupna opomba za admina ni vidna drugim', 'PROMPT §2 zasebnost, PM 1.4', async (c) => {
    const t = await as(browser, c, USERS.trainee, true);
    await open(t, 'moj-mesec');
    const unlock = t.getByRole('button', { name: 'Odkleni in uredi' });
    if (await unlock.isVisible().catch(() => false)) await unlock.click();
    const area = t.getByLabel(/Opomba za admina/).first();
    c.check(await area.count() > 0, 'Polje za zaupno opombo je na strani', 'Ni polja za zaupno opombo');
    await area.fill('SIM-ZAUPNO: terapija, prosim čim manj nočnih');
    await t.getByRole('button', { name: /^(Ponovno oddaj|Oddaj želje|Oddaj)$/ }).first().click();
    await settle(t);
    const adm = await as(browser, c, USERS.admin);
    const aTxt = JSON.stringify((await state(adm)).tables.wishSubmissions);
    c.check(aTxt.includes('SIM-ZAUPNO'), 'Vodja urnika opombo vidi', 'Vodja urnika opombe ne vidi');
    for (const [who, email] of [['kolega specialist', USERS.specialist], ['Vodja UC / urednik', USERS.editor]] as const) {
      const o = await as(browser, c, email);
      const txt = JSON.stringify((await state(o)).tables);
      c.check(!txt.includes('SIM-ZAUPNO'), `${who}: opombe ni v podatkih, ki jih dobi odjemalec`, `${who} dobi zaupno opombo v odgovoru strežnika`);
    }
  });
});

test('A4 po zaklepu: popravek želje samo s prošnjo', async ({ browser }) => {
  await scenario('A4', 'A. Zbiranje želja', 'Zaklep zbiranja in pozna prošnja po roku', 'PM 1.9', async (c) => {
    const a = await as(browser, c, USERS.admin);
    await open(a, 'plosca');
    await a.getByRole('button', { name: /Zakleni zbiranje/ }).click(); await settle(a);
    const dlgBtns = await buttons(a, '[role=dialog]');
    if (dlgBtns.length) { c.note(`Potrditveni dialog: ${dlgBtns.join(' / ')}`); await a.locator('[role=dialog] button').filter({ hasText: /Zakleni|Potrdi|Da/ }).last().click(); await settle(a); }
    const emp = await as(browser, c, USERS.specialist, true);
    await open(emp, 'moj-mesec');
    const text = (await emp.locator('main').innerText()).replace(/\s+/g, ' ');
    c.check(/zaklenjen|zaklep|po roku|Prošnja po roku/i.test(text), 'Zaposleni vidi, da je zbiranje zaprto', 'Zaposleni ne vidi, da je zbiranje zaprto');
    const late = emp.getByRole('button', { name: /Prošnja po roku/ });
    if (await late.count()) {
      await late.click(); await settle(emp);
      await c.shot(emp, 'prosnja-po-roku');
      await emp.locator('input[name=from]').fill('2027-02-02');
      await emp.locator('input[name=to]').fill('2027-02-03');
      if (await emp.locator('select[name=shiftCode]').count()) await emp.locator('select[name=shiftCode]').selectOption({ index: 1 });
      await emp.locator('textarea[name=description]').fill('SIM: popravek, prosto 2. in 3. 2. namesto 3. in 4. 2.');
      await emp.getByRole('button', { name: 'Oddaj prošnjo' }).click(); await settle(emp);
      c.note('Po oddaji: ' + (await emp.locator('[role=status],[role=alert],.auth-error,.req-card').allInnerTexts()).join(' | ').replace(/\s+/g, ' ').slice(0, 400));
      const reqs = (await state(emp)).tables.requests.filter((r: any) => /SIM:/.test(r.description ?? r.note ?? ''));
      c.note(`Prošnje po roku s SIM besedilom: ${reqs.length}`);
      c.check(reqs.length > 0, 'Prošnja je ustvarjena', 'Prošnja po roku ni shranjena', 'obstacle');
    } else c.fail('Gumba »Prošnja po roku« ni po zaklepu');
    // reopen so the following scenarios have an open month
    await open(a, 'plosca'); await settle(a);
    const reopen = a.getByRole('button', { name: /Odkleni|Odpri zbiranje|Ponovno odpri/ });
    if (await reopen.count()) { await reopen.first().click(); await settle(a); c.note('Zbiranje ponovno odprto'); }
    else c.obstacle('Po zaklepu na plošči ni očitnega gumba za ponovno odprtje zbiranja');
  });
});
