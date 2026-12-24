# Urnik UC – navodila za delo v repozitoriju

Spletna aplikacija za mesečne urnike zdravnikov urgentnega centra. Trenutno demo z anonimiziranimi podatki.

## Ukazi
- `npm run dev` – razvojni strežnik
- `npm test` – enotni testi (vitest)
- `npm run typecheck` – TypeScript
- `npm run build:single` – ena samostojna `dist/index.html` s polno lupino (razvoj, ogled)
- `npm run build:admin` → `dist-admin/index.html`, `npm run build:employee` → `dist-employee/index.html`: dve samostojni različici iste kode (admin za namizje, zaposleni za telefon)

## Pravila
- Besedilo v vmesniku je v slovenščini, koda, tabele in komentarji v angleščini.
- Samo anonimizirani podatki. Nikoli pravih imen ali e-naslovov, ne v kodi, ne v testih, ne v seedu.
- Vsi podatki gredo skozi `src/data/db.ts` (`db.list/get/upsert/remove/replace`, `useTable`). Ne uporabljaj `localStorage` neposredno za podatke aplikacije.
- Oblike podatkov so v `src/domain/types.ts`. Novo polje dodaj kot neobvezno; novo tabelo dodaj v `Tables` in v `buildSeed()` v `src/data/seed.ts`.
- Pravila domene (ure, obveza, pokritost, prazniki, kode) so v `src/domain/` in imajo teste. Ne podvajaj izračunov v komponentah.
- Pravilo, ki ni potrjeno, označi z `assumption: true` in naj bo nastavljivo.
- Usmerjanje: `src/ui/router.ts`, samo gola imena v hash (`#urnik`), brez poševnic in parametrov. Ostalo stanje pogleda je v React stanju.
- Brez `alert/confirm/prompt`, brez `window.print`, brez prenosov z `<a download>` kot edine poti: v predogledu so blokirani. Dialoge gradi v strani; pri izvozih ponudi tudi predogled in gumb Kopiraj.
- Brez zunanjih zahtevkov (fetch na druge gostitelje) in brez novih težkih odvisnosti brez razloga.
- Videz: razredi in žetoni (`--brand*` ipd.) iz `src/ui/styles.css`, signalno rdeča na beli/skoraj črni podlagi (potrjen oblikovalski paket, 21. 12. 2026; prvotna modra paleta je opuščena), svetla in temna tema. Rdeča besedila za kršitve, napake in praznike so posebej označena (`--red-text`). Mobilno najprej za zaposlene, velik zaslon za admina.
- Datumi: `d. m. yyyy`, teden se začne s ponedeljkom, pomočniki v `src/domain/dates.ts`.

## Zgradba
- `src/domain/` – tipi in čista pravila (s testi)
- `src/data/` – podatkovni sloj in seed
- `src/auth/session.tsx` – trenutni uporabnik in vloge
- `src/modules/<modul>/` – strani modulov: `auth`, `wishes`, `schedule`, `exports`, `other`
- `src/App.tsx` – po `appMode()` (`src/ui/mode.ts`, iz `import.meta.env.MODE`) izbere lupino: `src/shells/EmployeeShell.tsx`, `src/shells/AdminShell.tsx` ali polno (`full`). Poti so v skupnem `ROUTES`; `audience` na poti pove, v kateri različici je v glavni navigaciji. Moduli se ne podvajajo, razlika je samo v lupini (razredi `emp-` in `adm-` v `src/shells/shells.css`).
- Demo datum je v `src/domain/clock.ts` (`DEMO_TODAY`, za produkcijo `null`).
- Osebe izven razporeda (predstojnik, čakajoči računi) izloči `isRostered()` iz `src/domain/persons.ts`; uporabi ga v vseh mrežah, izračunih in izbirnikih.


## Real data (decision 21. 12. 2026)
Klemen replaced the anonymised demo with REAL 2026 schedules (names, no e-mails/phones: placeholders `@ukc.invalid`). `scripts/import-real-uc.py` reads the UC workbooks -> `src/data/real-uc.json` -> `src/data/seed-real.ts`. The app uses real data in every Vite mode; vitest and the SQL/RLS tooling still use the anonymised demo seed (`buildDemoSeed`). Repo must stay private. Admin = Dragana Stojnic (prepares the schedule), employee preview = Jasmina (Mina) Golc. `npm run build:perspective` makes the app with a person switcher. Not yet imported: EzP/MK sheets, pripravniki, wishes responses.

## AI vnos želj (Moje želje)
`src/domain/wishText.ts` (pravila, brez zunanje storitve, besedilo ostane v brskalniku, testi `wishText.test.ts`) + `src/modules/wishes/AiWishPanel.tsx` (»Napiši želje«, animiran vnos, Razveljavi vse). Če bo kdaj LLM, naj vrne isti `ParsedWishText`; ključ samo v Netlify nastavitvah.
- Admin: `src/domain/adminText.ts` + `src/modules/schedule/AdminTextDialog.tsx` (»✦ Napiši v urnik«): oseba po mehkem ujemanju (tipkarske napake, brez velikih črk), vpraša ob dvoumnosti, »do konca meseca«; vpis prek `onEdit` (razveljavljivo, upošteva želje). Skupni bralnik: `parseClauses` v `wishText.ts`.
- Merilnik prostega besedila: `src/domain/wishCorpus.ts` (sintetični primeri po vzorcu pravih mailov 2024–2026, brez imen in razlogov; gold = kaj naj se vpiše, `null` = naj javi »ne razumem«) + `wishCorpusEval.ts` + `wishCorpus.test.ts` (prag: nič napačnih vpisov, ≥95 % razumljenih). Nov način pisanja najprej dodaj kot primer v korpus.
