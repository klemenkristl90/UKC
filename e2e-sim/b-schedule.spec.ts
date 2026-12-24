import { expect, test } from '@playwright/test';
import { as, dialog, open, saveJson, scenario, settle, state, USERS } from './sim';

test.describe.configure({ mode: 'serial' });
const cell = (p: any, r: number, c: number) => p.locator(`[role=gridcell][data-r="${r}"][data-c="${c}"]`);
async function type(p: any, r: number, c: number, code: string) {
  await cell(p, r, c).click(); await p.keyboard.type(code); await p.keyboard.press('Enter');
  const ask = dialog(p).getByRole('button', { name: /Da, vpiši mimo/ });
  if (await ask.isVisible().catch(() => false)) await ask.click();
}

test('B7 sestava februarja iz oddanih želja', async ({ browser }) => {
  await scenario('B7', 'B. Sestava meseca', 'Februar 2027: Vpiši želje, Predlog po željah, objava osnutka za pregled', 'PROMPT M4/M5, F27', async (c) => {
    const a = await as(browser, c, USERS.admin);
    await open(a, 'urnik');
    await a.locator('#sch-month').selectOption('2027-02');
    await settle(a);
    const before = (await state(a)).tables.assignments.filter((x: any) => x.versionId === 'sch_ver_EZB_2027-02_1').length;
    c.note(`Osnutek februarja pred začetkom: ${before} vpisov (demo osnutek)`);
    const clear = a.getByRole('button', { name: 'Izprazni urnik' });
    if (!(await clear.isVisible())) { await a.locator('summary', { hasText: /Orodja pogleda in vnosa/ }).click(); c.note('Izprazni urnik je skrit pod »Orodja pogleda in vnosa« (en klik več)'); }
    await clear.click();
    await dialog(a).getByRole('button', { name: 'Izprazni vse' }).click(); await settle(a);
    const against = dialog(a).getByRole('button', { name: /Da, vpiši mimo/ });
    if (await against.isVisible().catch(() => false)) { c.obstacle('»Izprazni urnik« po potrditvi odpre še dialog »Spremembe so mimo želja« (brisanje izmene, ki jo je zaposleni želel); dvojna potrditev pri praznjenju.'); await against.click(); await settle(a); }
    const t0 = Date.now();
    await a.getByRole('button', { name: 'Vpiši želje' }).click();
    const wishDlg = (await dialog(a).innerText()).replace(/\s+/g, ' ');
    c.note('Vpiši želje: ' + wishDlg.slice(0, 220));
    await dialog(a).getByRole('button', { name: /Vpiši \d+ dni/ }).click(); await settle(a);
    await a.getByRole('button', { name: /Predlog po željah/ }).click();
    const prop = (await dialog(a).innerText()).replace(/\s+/g, ' ');
    c.note('Predlog: ' + prop.slice(0, 900));
    await c.shot(a, 'predlog-dialog');
    c.check(/Zasedenost je izpolnjena za vse dni/.test(prop), 'Predlog pove: zasedenost izpolnjena za vse dni', 'Predlog ima vrzeli v zasedenosti: ' + (prop.match(/Ne(?:zasedena|\s+uspe)[^.]*\./)?.[0] ?? prop.slice(300, 600)), 'obstacle');
    await dialog(a).getByRole('button', { name: 'Uporabi predlog' }).click(); await settle(a);
    const secs = (Date.now() - t0) / 1000;
    c.note(`Od praznega urnika do predloga: ${secs.toFixed(1)} s, ${'klikov štejejo v skupnem'}`);
    await c.shot(a, 'februar-mreza');
    const st = await state(a);
    const ver = st.tables.versions.find((v: any) => v.month === '2027-02' && v.unit === 'EZB');
    const rows = st.tables.assignments.filter((x: any) => x.versionId === ver.id);
    c.note(`Vpisov po predlogu: ${rows.length}`);
    c.check(rows.length > 150, 'Mesec je napolnjen', 'Predlog je ustvaril premalo vpisov');
    // coverage per day
    const rules = st.tables.coverageRules.filter((r: any) => r.unit === 'EZB');
    const gaps: string[] = [];
    for (let d = 1; d <= 28; d += 1) {
      const date = `2027-02-${String(d).padStart(2, '0')}`;
      for (const r of rules) { const n = rows.filter((x: any) => x.date === date && x.code.startsWith(r.group)).length; if (n < r.min || (r.max != null && n > r.max)) gaps.push(`${d}. ${r.group}=${n} (${r.min}${r.max ? '–' + r.max : '+'})`); }
    }
    c.check(gaps.length === 0, 'Pokritost EzB (BD ≥ 4, BN = 2) vse dni', `Luknje v pokritosti: ${gaps.slice(0, 8).join(', ')}${gaps.length > 8 ? '…' : ''} (${gaps.length})`, 'obstacle');
    saveJson('state-after-B7.json', st);
  });
});

test('B9 »Napiši v urnik«: napake v imenih, dvoumnost, do konca meseca', async ({ browser }) => {
  await scenario('B9', 'B. Sestava meseca', 'Besedilo za urnik: tipkarske napake, dvoumna imena, »do konca meseca«', 'PM 4.1–4.2, odločitev 24. 12.', async (c) => {
    const a = await as(browser, c, USERS.admin);
    await open(a, 'urnik');
    await a.locator('#sch-month').selectOption('2027-02');
    await settle(a);
    const btn = a.getByRole('button', { name: /Napiši v urnik/ });
    await btn.scrollIntoViewIfNeeded(); await btn.click();
    const dlg = dialog(a);
    const run = async (text: string) => { await dlg.locator('textarea').fill(text); await dlg.getByRole('button', { name: /Preberi besedilo/ }).click(); await a.waitForTimeout(500); const out = (await dlg.innerText()).replace(/\s+/g, ' '); c.note(`»${text.replace(/\n/g, ' / ')}« → ${out.slice(out.indexOf('Preberi besedilo') > 0 ? out.indexOf('Preberi besedilo') + 16 : 200, 900)}`); return out; };
    let t = await run('Specialist dopust 24.');
    c.check(/Katera oseba/.test(t), 'Dvoumno ime vpraša, katera oseba', 'Dvoumno ime ne vpraša');
    t = await run('Specialist 05 bolniška od 22. do konca meseca');
    c.check(/22\. do konca meseca/.test(t), '»Do konca meseca« razumljeno (BS)', '»Do konca meseca« ni razumljeno', 'obstacle');
    t = await run('Specialist 06 dopust 6. 2. in 8. 2.');
    c.check(/vikend|praznik|sobot|ni mogoče|preskoč|Nisem našel/i.test(t), 'Dopust samo na sobo in praznik se ne vpiše', 'Dopust na vikend/praznik se je pripravil za vpis: ' + t.slice(60, 260));
    t = await run('Specialist 07 LD 9. do 10.');
    c.check(!/Teh delov nisem razumel/.test(t), 'Kratica LD prepoznana', 'Kratica »LD« (in »BS«), ki jo vodja vsak dan piše v urnik (PM 4.1), v besedilu ni prepoznana; priznane so samo besede (dopust, bolniška) in SI/KU/SV', 'obstacle');
    t = await run('Specialist 08 prost 12. 3.');
    c.check(/Teh delov nisem razumel|drug|mesec/i.test(t), 'Datum v drugem mesecu ne vpiše tiho', 'Datum v drugem mesecu vpiše tiho');
    c.note('Opomba: demo imena so »Specialist NN«; za zanesljivo ujemanje po priimkih glej sim/probe-admin.ts (Zupn → predlaga Zupan, »Horvat LD« ni prepoznano).');
    await c.shot(a, 'napisi-v-urnik');
    await a.keyboard.press('Escape');
  });
});

test('B10 ročni popravki: opozorila pri kršitvah in razveljavitev', async ({ browser }) => {
  await scenario('B10', 'B. Sestava meseca', 'Ročni popravki: 5 zapored, dnevna po nočni, razveljavi', 'PM 6.2, PROMPT M4', async (c) => {
    const a = await as(browser, c, USERS.admin);
    await open(a, 'urnik');
    await a.locator('#sch-month').selectOption('2027-02');
    await settle(a);
    const r = 5;
    // find a row with free 5 consecutive days by overwriting: prior generated data may be there, we overwrite and undo
    for (let col = 1; col <= 5; col += 1) await type(a, r, col, 'BD1');
    const main = (await a.locator('main').innerText()).replace(/\s+/g, ' ');
    c.check(/zapored/i.test(main), 'Opozorilo: več kot 4 izmene zapored', 'Opozorila za 5 izmen zapored ni');
    await type(a, r, 8, 'BN1'); await type(a, r, 9, 'BD1');
    const main2 = (await a.locator('main').innerText()).replace(/\s+/g, ' ');
    c.check(/kršit|počitek/i.test(main2), 'Opozorilo: dnevna dan po nočni', 'Opozorila za dnevno po nočni ni');
    await c.shot(a, 'opozorila');
    for (let i = 0; i < 9; i += 1) await a.keyboard.press('Control+z');
    await settle(a);
    const st = await state(a);
    const ver = st.tables.versions.find((v: any) => v.month === '2027-02' && v.unit === 'EZB');
    c.note('Po razveljavitvi je osnutek ponovno shranjen na strežniku: ' + st.tables.assignments.filter((x: any) => x.versionId === ver.id).length + ' vpisov');
  });
});
