import { expect, test } from '@playwright/test';
import { as, buttons, dialog, open, scenario, settle, state, USERS } from './sim';

test.describe.configure({ mode: 'serial' });
const TODAY = new Date().toISOString().slice(0, 10);

/** Latest published rows (highest number per month and unit), the same rule the app uses. */
function published(st: any) {
  const best = new Map<string, any>();
  for (const v of st.tables.versions.filter((x: any) => x.status === 'published')) { const k = `${v.month}|${v.unit}`; if (!best.has(k) || best.get(k).number < v.number) best.set(k, v); }
  const ids = new Set([...best.values()].map((v) => v.id));
  return st.tables.assignments.filter((a: any) => ids.has(a.versionId));
}

test('C11 bolniška tik pred nočno', async ({ browser }) => {
  await scenario('C11', 'C. Med mesecem', 'Bolniška na dan nočne: prijava, kandidati, ponudba, prevzem', 'PM 3.1, PROMPT M8', async (c) => {
    const emp = await as(browser, c, USERS.specialist, true);
    const st0 = await state(emp);
    const pub = published(st0);
    const dayBefore = (d: string) => new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10);
    const dayAfter = (d: string) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
    const busy = (id: string, d: string) => pub.some((a: any) => a.personId === id && a.date === d);
    // A night of SPEC02 where the colleague (SPEC03, an account in this demo) is free around it, so the offer can be accepted in the browser.
    const mine = pub.filter((a: any) => a.personId === 'SPEC02' && a.date >= TODAY && /^BN/.test(a.code) && !busy('SPEC03', a.date) && !busy('SPEC03', dayBefore(a.date)) && !busy('SPEC03', dayAfter(a.date))).sort((x: any, y: any) => x.date.localeCompare(y.date));
    const shift = mine[0];
    c.note(`Izmena, na katero zbolim: ${shift.code} ${shift.date}`);
    const t0 = Date.now();
    await open(emp, 'bolniska');
    await emp.locator('input[type=date]').first().fill(shift.date);
    await emp.locator('input[type=date]').nth(1).fill(shift.date);
    await c.shot(emp, 'prijava-bolniske');
    await emp.getByRole('button', { name: /Pošlji prijavo adminu/ }).click(); await settle(emp);
    const st1 = await state(emp);
    const rep = st1.tables.sickReports.find((r: any) => r.personId === 'SPEC02' && r.status === 'reported');
    c.check(!!rep, 'Prijava je pri adminu (stanje »prijavljeno«)', 'Prijava bolniške ni nastala');
    c.check((await emp.locator('main').innerText()).includes('čaka'), 'Zaposleni vidi, da prijava čaka admina', 'Zaposleni ne vidi stanja prijave', 'obstacle');
    // admin
    const adm = await as(browser, c, USERS.admin);
    const bellBefore = (await state(adm)).tables.notifications.filter((n: any) => /bolni/i.test(n.text ?? '') && /Specialist 02/.test(n.text ?? '')).length;
    c.note(`Obvestila adminu o tej bolniški: ${bellBefore}`);
    await open(adm, 'menjave');
    await adm.getByRole('button', { name: /^Bolniška/ }).first().click(); await settle(adm);
    const card = adm.locator('.ot-card').filter({ hasText: 'Specialist 02' }).filter({ hasText: 'Potrdi bolniško' }).first();
    c.check(await card.count() > 0, 'Admin vidi prijavo s kandidati', 'Admin ne vidi prijave', 'fail');
    const cardText = (await card.innerText()).replace(/\s+/g, ' ');
    c.note('Kartica: ' + cardText.slice(0, 380));
    const top = [...cardText.matchAll(/\d+\. (Specialist \d+|Specializant \d+)[^·]*· saldo ([-+0-9, ]+) h/g)].slice(0, 5).map((m) => `${m[1]} (${m[2].trim()} h)`);
    c.note('Prvih 5 kandidatov: ' + top.join(', '));
    const st2 = await state(adm);
    const jobs = (id: string) => published(st2).filter((a: any) => a.personId === id && a.date.startsWith(shift.date.slice(0, 7))).length;
    const zeroTop = top.filter((t) => jobs(t.split(' (')[0].replace('Specialist ', 'SPEC').replace('Specializant ', 'SPZ')) === 0);
    if (zeroTop.length >= 3) c.obstacle(`Prvi kandidati so osebe brez ene izmene ta mesec (${zeroTop.length} od 5, saldo −176 h): razvrščanje po najnižjem saldu najprej ponudi tistim, ki ta mesec verjetno sploh ne delajo`);
    await card.getByText('Ponudi več osebam').click(); await settle(adm);
    await c.shot(adm, 'ponudi-vec');
    const names = (await card.locator('label').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim().split(' saldo')[0]);
    c.note('Seznam za ponudbo: ' + names.join(', '));
    const box = card.locator('label', { hasText: /Specialist 03/ }).first();
    const target = (await box.count()) ? box : card.locator('input[type=checkbox]').first().locator('xpath=..');
    const targetName = (await target.innerText()).replace(/\s+/g, ' ').trim();
    await target.locator('input[type=checkbox]').check();
    c.note('Ponudba izbranemu: ' + targetName);
    await card.getByRole('button', { name: 'Potrdi bolniško' }).click(); await settle(adm);
    const st3 = await state(adm);
    const rep2 = st3.tables.sickReports.find((r: any) => r.id === rep.id);
    c.check(rep2?.status === 'confirmed', 'Bolniška potrjena', 'Bolniška ni potrjena: ' + rep2?.status);
    const open1 = st3.tables.openShifts.find((o: any) => o.date === shift.date && o.code === shift.code && o.fromPersonId === 'SPEC02');
    c.check(!!open1 && open1.status === 'open', `Odprta izmena z ${open1?.offeredTo?.length} ponudbami`, 'Odprta izmena ni nastala');
    const bs = published(st3).some((a: any) => a.personId === 'SPEC02' && a.date === shift.date && a.code === 'BS');
    c.check(bs, 'Urnik zaposlenega ima BS na ta dan', 'BS ni vpisan');
    // The ranked list hides the people who really work: second round from the open shifts, all people.
    await open(adm, 'menjave'); await adm.getByRole('button', { name: /^Bolniška/ }).first().click(); await settle(adm);
    await adm.locator('.ot-urgent').filter({ hasText: 'Specialist 02' }).getByRole('button', { name: 'Kandidati' }).click(); await settle(adm);
    await adm.locator('.ot-urgent').filter({ hasText: 'Specialist 02' }).getByRole('button', { name: /Pokaži vse \(\d+\)/ }).click(); await settle(adm);
    const pick = adm.getByLabel('Ponudi osebi Specialist 03').first();
    c.check(await pick.count() > 0, 'Kolega je v seznamu »Pokaži vse«', 'Kolega ni v seznamu', 'obstacle');
    const defaults = await adm.locator('.ot-table input[type=checkbox]:checked:not([disabled])').count();
    c.note(`Pred izbiro je v odprti izmeni že označenih ${defaults} oseb (privzeto prvih pet po saldu)`);
    if (defaults > 0) c.obstacle(`Privzeto je označenih ${defaults} oseb, zato »Pošlji ponudbo izbranim« brez pregleda pošlje ponudbo petim najnižjim saldom (prejemniki ob potrditvi ostanejo brez pozornosti)`);
    await pick.check();
    await adm.getByRole('button', { name: /Pošlji ponudbo izbranim/ }).first().click(); await settle(adm);
    const st3b = await state(adm);
    const open2 = st3b.tables.openShifts.find((o: any) => o.id === open1?.id);
    c.note(`Ponudbo je dobilo: ${open2?.offeredTo?.join(', ')}`);
    const gotId = 'SPEC03';
    const accName = USERS.editor;
    const colleague = await as(browser, c, accName, true);
    await open(colleague, 'menjave'); await settle(colleague);
    const offer = colleague.getByRole('button', { name: 'Sprejmem izmeno' }).first();
    c.check(await offer.count() > 0, 'Kolega vidi ponudbo na telefonu', 'Kolega ne vidi ponudbe (obvestilo/zavihek)');
    await c.shot(colleague, 'ponudba-na-telefonu');
    if (await offer.count()) { await offer.click(); await settle(colleague); }
    const st4 = await state(adm);
    const filled = st4.tables.openShifts.find((o: any) => o.id === open1?.id);
    c.check(filled?.status === 'filled', `Izmena prevzeta (${filled?.filledBy})`, 'Izmena po sprejemu ni zapolnjena');
    c.check(published(st4).some((a: any) => a.personId === filled?.filledBy && a.date === shift.date && a.code === shift.code), 'Urnik: izmena je pri novem zdravniku', 'Urnik ne kaže prevzema');
    c.note(`Od prijave do zapolnjene izmene: ${((Date.now() - t0) / 1000).toFixed(0)} s (3 osebe, brez čakanja na ljudi)`);
  });
});

test('C12 menjava 1:1 in menjava, ki krši počitek', async ({ browser }) => {
  await scenario('C12', 'C. Med mesecem', 'Menjava 1:1 (zaposleni → kolega → vodja) in poskus menjave v kršitev', 'PM 2.1, 2.8', async (c) => {
    const user = await as(browser, c, USERS.specialist, true);
    await open(user, 'menjave');
    const form = user.locator('.ot-form');
    const mineSel = form.locator('select').first();
    const count = await mineSel.locator('option').count();
    let picked = '';
    let disabledSeen = 0; let disabledReason = '';
    for (let i = count - 1; i >= 1; i -= 1) {
      await mineSel.selectOption({ index: i });
      await form.locator('select').nth(1).selectOption({ label: 'Specialist 03' });
      disabledSeen += await form.locator('input[name=ot-swap-to][disabled]').count();
      if (!disabledReason && disabledSeen) disabledReason = (await form.innerText()).replace(/\s+/g, ' ').match(/(Dve izmeni[^.]*\.|po nočni[^.]*\.|ne dela v enoti[^.]*\.)/)?.[0] ?? '';
      const free = form.locator('input[name=ot-swap-to]:not([disabled])');
      if (!picked && await free.count()) { await free.last().check(); picked = (await mineSel.locator('option').nth(i).innerText()).trim(); break; }
    }
    c.note(`Menjava, ki jo ponudi aplikacija: ${picked}; onemogočenih možnosti na poti: ${disabledSeen}${disabledReason ? ' (razlog: ' + disabledReason + ')' : ''}`);
    c.check(!!picked, 'Najdena izvedljiva menjava', 'Ni izvedljive menjave');
    c.check(disabledSeen > 0, 'Neveljavne menjave so onemogočene že v obrazcu', 'Neveljavnih menjav obrazec ne onemogoči', 'obstacle');
    await c.shot(user, 'obrazec-menjave');
    await form.getByRole('button', { name: /Oddaj|Pošlji/ }).click(); await settle(user);
    const st1 = await state(user);
    const swap = st1.tables.swaps.filter((x: any) => x.requesterId === 'SPEC02' && x.status === 'waiting_counterpart').pop();
    c.check(!!swap, 'Prošnja čaka sodelavca', 'Prošnja ni nastala');
    const mate = await as(browser, c, USERS.editor, true);
    await open(mate, 'menjave');
    await mate.locator('button:not([disabled])').filter({ hasText: /^Potrdi$/ }).last().click(); await settle(mate);
    const adm = await as(browser, c, USERS.admin);
    await open(adm, 'menjave');
    await adm.getByRole('button', { name: /Menjave za potrditev|Vse menjave/ }).click();
    const card = adm.locator('.ot-card, .req-card').filter({ hasText: swap?.fromCode ?? 'BD' }).first();
    c.note('Preverjanje, ki ga vidi vodja: ' + ((await adm.locator('main').innerText()).match(/Preverjanje: [^\n]*/)?.[0] ?? '—'));
    const approve = adm.getByRole('button', { name: 'Potrdi menjavo' });
    for (let n = await approve.count(); n > 0; n -= 1) { await approve.first().click(); await adm.waitForTimeout(150); }
    await settle(adm);
    const st2 = await state(adm);
    c.check(st2.tables.swaps.find((x: any) => x.id === swap?.id)?.status === 'approved', 'Vodja potrdi, menjava izvedena', 'Menjava po potrditvi ni izvedena');
    const notif = st2.tables.notifications.filter((n: any) => /menjav/i.test(n.text ?? '')).length;
    c.note(`Obvestil o menjavah v sistemu: ${notif}`);
    c.check(st2.tables.audit.some((a: any) => /swap/i.test(a.action)), 'Dnevnik sprememb ima zapis o menjavi', 'Dnevnik sprememb brez zapisa', 'obstacle');
  });
});

test('C13 dopust čez vikend in praznik', async ({ browser }) => {
  await scenario('C13', 'C. Med mesecem', 'Prošnja za dopust čez vikend: vikend se preskoči, vodja potrdi', 'PM 4.1, odločitev 24. 12.', async (c) => {
    const user = await as(browser, c, USERS.trainee, true);
    await open(user, 'odsotnosti');
    await user.getByRole('button', { name: /Nova odsotnost/ }).click();
    await user.locator('select[name=type]').selectOption('leave');
    await user.locator('input[name=from]').fill('2027-01-15');
    await user.locator('input[name=to]').fill('2027-01-19');
    const form = (await user.locator('.req-form').innerText()).replace(/\s+/g, ' ');
    c.check(/Sobote, nedelje in prazniki v obdobju se preskočijo/.test(form), 'Obrazec pove, da se vikendi preskočijo', 'Obrazec ne pove za vikende', 'obstacle');
    await user.locator('textarea[name=description]').fill('SIM: dopust 15.–19. 1.');
    await user.getByRole('button', { name: 'Oddaj prošnjo' }).click(); await settle(user);
    const adm = await as(browser, c, USERS.admin);
    await open(adm, 'odsotnosti');
    const card = adm.locator('.req-card').filter({ hasText: 'SIM: dopust' });
    c.check(await card.count() === 1, 'Vodja vidi prošnjo', 'Vodja ne vidi prošnje');
    const impact = (await card.innerText()).replace(/\s+/g, ' ');
    c.note('Vpliv, ki ga vidi vodja: ' + impact.slice(0, 300));
    await card.getByRole('button', { name: 'Vzemi v obravnavo' }).click();
    await card.locator('textarea').fill('Odobreno.');
    await card.getByRole('button', { name: 'Potrdi' }).click(); await settle(adm);
    const st = await state(adm);
    const days = st.tables.assignments.filter((a: any) => a.personId === 'SPZ01' && a.code === 'LD' && a.date >= '2027-01-15' && a.date <= '2027-01-19').map((a: any) => a.date.slice(8)).sort();
    c.note('LD vpisan na: ' + days.join(', ') + ' (16. in 17. 1. sta sobota in nedelja)');
    const sun = st.tables.assignments.filter((a: any) => a.personId === 'SPZ01' && a.date === '2027-01-17').map((a: any) => a.code);
    c.note('Izmene te osebe 17. 1. (nedelja) po potrditvi dopusta: ' + (sun.join(', ') || 'nobene'));
    if (sun.some((x: string) => /^B|^P/.test(x))) c.obstacle('Po potrditvi dopusta ostane izmena na nedeljo 17. 1. v dopustu (vikend ni dopust, a oseba je v dopustu): vodja mora izmeno ročno premakniti, aplikacija tega ne predlaga');
    c.check(days.length > 0 && !days.includes('16') && !days.includes('17'), 'Dopust samo na delovne dni', 'Dopust je vpisan na vikend ali sploh ni vpisan: ' + days.join(','));
    c.check(/vpliv|pokritost|BD|BN/i.test(impact), 'Vodja vidi vpliv na pokritost', 'Vodja ne vidi vpliva na pokritost', 'obstacle');
  });
});
