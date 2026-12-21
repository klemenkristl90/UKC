# Urnik UC

Spletna aplikacija za mesečne urnike zdravnikov urgentnega centra: zbiranje želja, izdelava in objava
urnika (EzB, EzP/MK, pripravniki), menjave, odsotnosti, zahteve z odobritvami, evidenca ur in
informativni obračun.

## Testni računi (izmišljeni podatki)

Geslo za vse: `Urnik-demo-2027`

| Vloga | E-pošta |
| --- | --- |
| Administrator | `admin@urnik-uc.test` |
| Vodja urnika (ureja urnike vseh enot) | `vodja@urnik-uc.test` |
| Specialist | `specialist@urnik-uc.test` |
| Specializant | `specializant@urnik-uc.test` |

Računi so navedeni tudi na strani za prijavo. V gostovani različici so vsi podatki izmišljeni
(osebe »Specialist 01« ipd.). Seznam na prijavi se skrije z `VITE_DEMO_LOGINS=0` ob gradnji.

## Zagon na svojem računalniku

Potrebuješ Node.js 22.

```bash
npm install
npm run build:server   # zgradi aplikacijo v dist-server in pripravi demo podatke
npm start              # http://localhost:8787
```

Podatki se shranijo v `.data/store.json`. Za čist začetek to datoteko izbriši.
Če nastaviš `DATABASE_URL` (Postgres), se podatki shranjujejo v bazo (tabela `app_kv`).

Razvoj z osveževanjem: `npm start` v enem oknu in `npx vite --mode server` v drugem.

## Testi

```bash
npm test               # enotni testi in testi strežnika (vitest)
npm run build:server && npx playwright test    # testi skozi brskalnik proti pravemu strežniku
```

Testi skozi brskalnik pokrivajo: A prijavo in registracijo, B zahteve, C urnik, D menjave,
E ure in obračun, F pravice dostopa ter preklik vseh strani in gumbov za vsako vlogo
(namizje in telefon).

## Objava na Netlify

1. Na netlify.com izberi **Add new site › Import an existing project › GitHub** in ta repozitorij.
2. Nastavitve gradnje se preberejo iz `netlify.toml` (ukaz `npm run build:server`, mapa `dist-server`).
3. Pritisni **Deploy**. Podatki se shranjujejo v Netlify Blobs, brez dodatnih nastavitev.
4. Neobvezno: v **Site configuration › Environment variables** dodaj `DATABASE_URL` (Postgres v EU),
   potem se podatki shranjujejo v bazo. Za e-pošto dodaj `RESEND_API_KEY` in `MAIL_FROM`. Skrivnosti se vpisujejo samo tam, nikoli v kodo ali klepet.

## Tehnologija

- Odjemalec: Vite, React, TypeScript. Brez zunanjih storitev v brskalniku (pisava in QR koda sta v paketu).
- Strežnik: ena funkcija `handle(Request) → Response` v `server/core.ts`. Teče kot Netlify Function
  (`netlify/functions/api.mts`) ali kot lokalni strežnik Node (`server/dev.ts`).
- Podatki: shramba ključ–vrednost z različicami (`server/store.ts`): Netlify Blobs, Postgres ali datoteka.
- Pravice: `server/policy.ts` preveri vsako branje in vsako spremembo na strežniku.

## Varnost

- Gesla so shranjena kot zgoščene vrednosti scrypt s soljo. Najmanj 8 znakov, črka in številka.
- Seja je naključen žeton v piškotku HttpOnly, SameSite=Lax (v gostovani različici tudi Secure);
  na strežniku je shranjena samo njegova zgoščena vrednost.
- Zaščita pred ugibanjem gesel: po 8 napačnih poskusih 10 minut premora.
- Nov račun velja šele po odobritvi administratorja. Nihče ne more odobriti sebe, spremeniti svoje
  vloge ali potrditi svoje zahteve.
- Vsak vidi ure, saldo in obračun samo zase; vse vidi samo administrator. Plačilne liste vidi samo lastnik.
- Pozabljeno geslo: prošnja pride administratorju, ta ustvari enkratno povezavo (velja 24 ur).
- V kodi ni skrivnosti. V repozitoriju in v gostovani različici ni pravih osebnih podatkov.

## Znane omejitve

- Obračun plače je informativen: postavke in dodatki so nastavljivi, niso pa uradna plačna pravila.
- Potisna obvestila delujejo brez nastavitev (ključ se ustvari ob prvi uporabi in ostane v shrambi).
  Vsak jih vklopi v Profilu. Na iPhonu je treba aplikacijo prej dodati na začetni zaslon (iOS 16.4+).
  Dostava na prave naprave v samodejnih testih ni preverjena, ker testno okolje nima dostopa do
  potisnih storitev brskalnikov; preveri jo z gumbom »Pošlji testno obvestilo«.
- E-pošta je izklopljena, dokler v okolju gostitelja nista nastavljena `RESEND_API_KEY` in `MAIL_FROM`
  (potrebna je lastna domena). Do takrat gre pozabljeno geslo prek administratorja.
- Odjemalec prejme celotno kopijo podatkov, ki jih oseba sme videti, in jo osvežuje vsakih nekaj sekund.
  Za nekaj sto oseb je to dovolj; za več bi bilo treba prenašati samo spremembe.
- Netlify Blobs nima samodejnih varnostnih kopij; za pravo rabo priporočamo Postgres (`DATABASE_URL`).
- Zasebne različice za pregled (`build:admin`, `build:employee`, `build:perspective`) uporabljajo prave
  urnike in ostanejo zasebne; javna različica (`build:server`) jih ne vsebuje.

## Zgradba repozitorija

- `src/modules/<modul>`: strani (auth, wishes, schedule, requests, timesheet, payroll, exports, other)
- `src/domain`: pravila in izračuni s testi
- `src/data`: podatkovni sloj in sinhronizacija s strežnikom
- `server`: API, pravice, shramba
- `e2e`: testi skozi brskalnik
- `supabase`: starejša shema z RLS (ni v uporabi v tej različici)
