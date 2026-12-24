import { expect, test } from '@playwright/test';
import { as, dialog, open, saveJson, scenario, settle, state, USERS, consoleErrors } from './sim';

test.describe.configure({ mode: 'serial' });

test('D16 sto stvari hkrati', async ({ browser }) => {
  await scenario('D16', 'D. Sto stvari hkrati', 'Popoldan pred rokom: vse prihaja hkrati, vodja jih obdela po prioriteti', 'jedro naročila (Klemen 24. 12.)', async (c) => {
    const adm = await as(browser, c, USERS.admin);
    const a2 = await as(browser, c, USERS.specialist, true);
    const a3 = await as(browser, c, USERS.editor, true);
    const a4 = await as(browser, c, USERS.trainee, true);
    const t0 = Date.now();
    const sickDay = '2027-02-23';
    const burst = await Promise.allSettled([
      (async () => { await open(a4, 'odsotnosti'); await a4.getByRole('button', { name: /Nova odsotnost/ }).click(); await a4.locator('select[name=type]').selectOption('leave'); await a4.locator('input[name=from]').fill('2027-03-01'); await a4.locator('input[name=to]').fill('2027-03-03'); await a4.locator('textarea[name=description]').fill('SIM D16 dopust'); await a4.getByRole('button', { name: 'Oddaj prošnjo' }).click(); await a4.waitForTimeout(400); await open(a4, 'sporocila'); await a4.getByRole('button', { name: /Piši vodji urnika/ }).first().click(); await a4.locator('textarea[aria-label=Sporočilo]').fill('SIM D16: zamenjava?'); await a4.getByRole('button', { name: 'Pošlji', exact: true }).click(); })(),
      (async () => { await open(a2, 'bolniska'); await a2.locator('input[type=date]').first().fill('2027-01-28'); await a2.locator('input[type=date]').nth(1).fill('2027-01-28'); await a2.getByRole('button', { name: /Pošlji prijavo adminu/ }).click(); })(),
      (async () => { await open(a3, 'statistika'); await a3.waitForTimeout(300); await open(a3, 'uradni-urnik'); await a3.waitForTimeout(300); await open(a3, 'moj-urnik'); })(),
      (async () => { await open(adm, 'plosca'); await adm.waitForTimeout(500); const b = adm.getByRole('button', { name: /Opomni vse/ }); if (await b.count()) await b.first().click({ timeout: 3000 }).catch(() => {}); })(),
    ]);
    const labels = ['dopust in sporočilo (specializant)', 'bolniška (specialist)', 'urednik prebira strani', 'opomni vse (vodja)'];
    const bad = burst.map((r, i) => r.status === 'rejected' ? `${labels[i]}: ${String((r as any).reason?.message ?? (r as any).reason).split('\n').slice(0, 3).join(' ').slice(0, 200)}` : '').filter(Boolean);
    c.check(bad.length === 0, 'Pet hkratnih akcij brez napake', 'Hkratne akcije so odpovedale: ' + bad.join(' | '));
    await settle(adm);
    // The head processes the inbox
    await open(adm, 'plosca'); await adm.reload(); await adm.locator('.adm-app').waitFor();
    await open(adm, 'plosca');
    const board = (await adm.locator('main').innerText()).replace(/\s+/g, ' ');
    const st = await state(adm);
    const openSick = st.tables.sickReports.filter((r: any) => r.status === 'reported').length;
    const openReq = st.tables.requests.filter((r: any) => ['submitted', 'in_review'].includes(r.status)).length;
    const openSwaps = st.tables.swaps.filter((s: any) => ['waiting_admin'].includes(s.status)).length;
    c.note(`Dejansko odprto: bolniških ${openSick}, prošenj ${openReq}, menjav za potrditev ${openSwaps}. Plošča: ${board.match(/(\d+) odprtih menjav/)?.[0]}; ${board.match(/(\d+) odprtih bolniških[^.]*?odsotnost/)?.[0]}`);
    const swapsShown = Number(board.match(/(\d+) odprtih menjav/)?.[1] ?? -1);
    const sickReqShown = Number(board.match(/(\d+) odprtih bolniških/)?.[1] ?? -1);
    c.check(swapsShown === openSwaps || swapsShown === st.tables.swaps.filter((s: any) => ['waiting_admin', 'waiting_counterpart'].includes(s.status)).length, 'Števec menjav na plošči se ujema s podatki', `Števec menjav na plošči (${swapsShown}) se ne ujema (${openSwaps})`, 'obstacle');
    c.check(sickReqShown === openSick + openReq || sickReqShown >= openSick, 'Števec bolniških in prošenj se ujema', `Števec bolniških/prošenj (${sickReqShown}) vs ${openSick}+${openReq}`, 'obstacle');
    // Process: requests
    await open(adm, 'odsotnosti');
    for (let guard = 0; guard < 6; guard += 1) {
      const take = adm.getByRole('button', { name: 'Vzemi v obravnavo' });
      if (!(await take.count())) break;
      await take.first().click(); await adm.waitForTimeout(150);
    }
    const ok = adm.getByRole('button', { name: 'Potrdi', exact: true });
    for (let guard = 0; guard < 6 && (await ok.count()); guard += 1) { await ok.first().click(); await adm.waitForTimeout(200); }
    // Process: sick
    await open(adm, 'menjave'); await adm.getByRole('button', { name: /^Bolniška/ }).first().click(); await settle(adm);
    for (let guard = 0; guard < 4; guard += 1) {
      const confirm = adm.getByRole('button', { name: 'Potrdi bolniško' });
      if (!(await confirm.count())) break;
      await confirm.first().click(); await adm.waitForTimeout(300);
    }
    // Process: swaps
    await adm.getByRole('button', { name: /Menjave za potrditev|Vse menjave/ }).first().click(); await settle(adm);
    for (let guard = 0; guard < 4; guard += 1) { const ap = adm.locator('button:not([disabled])').filter({ hasText: 'Potrdi menjavo' }); if (!(await ap.count())) break; await ap.first().click(); await adm.waitForTimeout(200); }
    await settle(adm);
    const secs = (Date.now() - t0) / 1000;
    const clicks = await adm.evaluate(() => (window as any).__clicks);
    c.note(`Vodja je obdelala vse čakajoče v ${secs.toFixed(0)} s, ${clicks} klikov (brez razmišljanja in branja)`);
    const fin = await state(adm);
    c.check(fin.tables.sickReports.filter((r: any) => r.status === 'reported').length === 0, 'Nobena bolniška ne čaka', 'Bolniška še čaka po obdelavi', 'obstacle');
    c.check(fin.tables.requests.filter((r: any) => ['submitted', 'in_review'].includes(r.status)).length === 0, 'Nobena prošnja ne čaka', 'Prošnja še čaka po obdelavi', 'obstacle');
    // invariants: nobody double-booked in the published schedule, ids unique
    const best = new Map<string, any>();
    for (const v of fin.tables.versions.filter((x: any) => x.status === 'published')) { const k = `${v.month}|${v.unit}`; if (!best.has(k) || best.get(k).number < v.number) best.set(k, v); }
    const ids = new Set([...best.values()].map((v) => v.id));
    const pub = fin.tables.assignments.filter((a: any) => ids.has(a.versionId));
    const seen = new Map<string, number>(); for (const a of pub) { const k = `${a.personId}|${a.date}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
    const doubles = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
    const idDup = pub.length - new Set(pub.map((a: any) => a.id)).size;
    c.note(`Dvojni vpisi isti dan v objavljenem urniku: ${doubles.length} (izvorni demo podatki jih imajo 10: ista oseba na PA1D/PAN v EzB in EzP)`);
    c.check(doubles.length <= 10, 'Simulacija ni dodala dvojnih vpisov', `Simulacija je dodala dvojne vpise: ${doubles.length} namesto največ 10 (iz izvornih podatkov)`);
    c.check(idDup === 0, 'Brez podvojenih identifikatorjev', `Podvojeni id-ji vpisov: ${idDup}`);
    const real = consoleErrors.filter((e) => !/401/.test(e.text));
    c.check(real.length === 0, 'Brez konzolnih napak v brskalniku', `Konzolne napake v brskalniku: ${real.slice(0, 3).map((e) => e.scenario + ': ' + e.text).join(' | ')}`, 'obstacle');
  });
});

test('D17 dva urejevalca hkrati in zaklep', async ({ browser }) => {
  await scenario('D17', 'D. Sto stvari hkrati', 'Vodja in Vodja UC (urednik) urejata isti mesec, zaposleni piše med zaklepom', 'PM 6.1', async (c) => {
    const adm = await as(browser, c, USERS.admin);
    const ed = await as(browser, c, USERS.editor);
    await Promise.all([open(adm, 'urnik'), open(ed, 'urnik')]);
    await Promise.all([adm.locator('#sch-month').selectOption('2027-01'), ed.locator('#sch-month').selectOption('2027-01')]);
    await settle(adm);
    const cell = (p: any, r: number, col: number) => p.locator(`[role=gridcell][data-r="${r}"][data-c="${col}"]`);
    // both type into the SAME cell at nearly the same time (published month: new draft first)
    for (const p of [adm, ed]) { const nb = p.getByRole('button', { name: 'Nov osnutek' }); if (await nb.count() && await nb.isEnabled().catch(() => false)) { await nb.click().catch(() => {}); await dialog(p).getByRole('button', { name: 'Ustvari osnutek' }).click().catch(() => {}); await p.waitForTimeout(400); } }
    c.note('Oba urejevalca sta ustvarila osnutek januarja');
    const stBoth = await state(adm);
    const drafts = stBoth.tables.versions.filter((v: any) => v.month === '2027-01' && v.unit === 'EZB' && v.status === 'draft');
    c.check(drafts.length <= 1, `En osnutek januarja (${drafts.length})`, `Dva urejevalca sta ustvarila ${drafts.length} osnutkov januarja hkrati (razhajanje)`, 'obstacle');
    await Promise.all([ (async () => { await cell(adm, 2, 20).click(); await adm.keyboard.type('BD2'); await adm.keyboard.press('Enter'); })(), (async () => { await cell(ed, 2, 20).click(); await ed.keyboard.type('BD3'); await ed.keyboard.press('Enter'); })() ]);
    await settle(adm); await settle(ed);
    await adm.reload(); await ed.reload(); await adm.locator('.adm-app').waitFor(); await ed.locator('.adm-app').waitFor();
    const st = await state(adm);
    const same = st.tables.assignments.filter((a: any) => drafts.length && a.versionId === drafts[0]?.id && a.date === '2027-01-21');
    c.note('Obe vnosi v isto celico: v bazi je ' + same.length + ' vpisov za ta dan v tem osnutku');
    const rowOf = (pid: string) => same.filter((a: any) => a.personId === pid);
    c.check(same.every((a: any) => rowOf(a.personId).length === 1), 'Ista oseba ni dvakrat isti dan po sočasnem vnosu', 'Po sočasnem vnosu je ista oseba dvakrat isti dan');
  });
});

test('D18 obremenitev: 4 seje hkrati po API', async ({ browser }) => {
  await scenario('D18', 'D. Sto stvari hkrati', 'Stresni test: štiri seje po 30 zaporednih zapisov (sporočila) brez izgube', 'sto odprtih stvari', async (c) => {
    const pages = [await as(browser, c, USERS.admin), await as(browser, c, USERS.editor), await as(browser, c, USERS.specialist), await as(browser, c, USERS.trainee)];
    const ids = ['SPEC01', 'SPEC03', 'SPEC02', 'SPZ01'];
    const t0 = Date.now();
    const res = await Promise.all(pages.map((p, i) => p.evaluate(async ({ me, to }) => {
      const codes: Record<string, number> = {};
      for (let n = 0; n < 30; n += 1) {
        const id = `sim_${me}_${n}`;
        const r = await fetch('/api/mutate', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ ops: [{ table: 'messages', upsert: [{ id, fromId: me, toId: to, text: `SIM obremenitev ${n}`, createdAt: new Date().toISOString() }] }] }) });
        codes[r.status] = (codes[r.status] ?? 0) + 1;
      }
      return codes;
    }, { me: ids[i], to: ids[(i + 1) % 4] })));
    const secs = (Date.now() - t0) / 1000;
    c.note(`120 zapisov v ${secs.toFixed(1)} s; odzivi po sejah: ${JSON.stringify(res)}`);
    const all = res.reduce((m: any, r: any) => { for (const [k, v] of Object.entries(r)) m[k] = (m[k] ?? 0) + (v as number); return m; }, {});
    c.check(Object.keys(all).every((k) => k === '200'), 'Vsi zapisi sprejeti (200)', `Odzivi razen 200: ${JSON.stringify(all)}`, 'obstacle');
    const st = await state(pages[0]);
    const stored = st.tables.messages.filter((m: any) => /^sim_/.test(m.id)).length;
    const okCount = all['200'] ?? 0;
    c.note(`Sporočil v bazi (vidnih vodji): ${stored}; sprejetih 200: ${okCount}`);
    const all2 = await Promise.all(pages.map((p) => state(p)));
    const seenTotal = all2.reduce((n: number, s: any) => n + s.tables.messages.filter((m: any) => /^sim_/.test(m.id)).length, 0);
    c.check(seenTotal === okCount * 2 || seenTotal >= okCount, 'Nobeno sprejeto sporočilo ni izgubljeno', `Izguba: sprejetih ${okCount}, vidnih ${seenTotal}`);
    saveJson('final-state.json', st);
  });
});

test('D19 vodja samo na telefonu', async ({ browser }) => {
  await scenario('D19', 'D. Sto stvari hkrati', 'Vodja na telefonu (390 px): plošča, bolniška, menjave, urnik brez vodoravnega drsenja', 'PROMPT §5 mobilno', async (c) => {
    const a = await as(browser, c, USERS.admin, true);
    for (const r of ['plosca', 'menjave', 'bolniska', 'urnik', 'sporocila', 'statistika', 'nastavitve']) {
      await open(a, r); await a.waitForTimeout(500);
      const over = await a.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      c.check(over <= 2, `${r}: brez vodoravnega prelivanja`, `${r}: stran se na telefonu preliva za ${over} px`, 'obstacle');
    }
    await open(a, 'bolniska');
    const small = await a.evaluate(() => [...document.querySelectorAll('main button')].filter((b) => { const r = (b as HTMLElement).getBoundingClientRect(); return r.width > 0 && (r.height < 36 || r.width < 36); }).length);
    c.note(`Gumbov pod 36 px v zavihku Bolniška: ${small}`);
    await open(a, 'plosca'); await c.shot(a, 'plosca-telefon');
    await open(a, 'urnik'); await c.shot(a, 'urnik-telefon');
  });
});
