# Urnik UC

Spletna aplikacija za mesečne urnike zdravnikov urgentnega centra: zbiranje želja, izdelava in objava
urnika (EzB, EzP/MK, pripravniki), menjave in odsotnosti z odobritvami, statistika in zasebni pregled plače.

## Demo dostop

Geslo za oba: `Urnik-demo-2027`

| Vloga | E-pošta | V gostovani različici |
| --- | --- | --- |
| Vodja (administrator) | `admin@urnik-uc.test` | Dragana Stojnić |
| Zaposleni | `specialist@urnik-uc.test` | Mina Golc |

Oba sta navedena na strani za prijavo (skrije ju `VITE_DEMO_LOGINS=0` ob gradnji).

Gostovana različica (`UC_REAL_NAMES=1` in `VITE_UC_REAL=1` v `netlify.toml`, odločitev 22. 12. 2026) kaže prave
urnike EzB od januarja 2026 do januarja 2027 s pravimi imeni, brez e-naslovov, telefonov in plač; stran ni
indeksirana (`noindex`, `robots.txt`). Brez teh dveh spremenljivk (lokalno in v testih) so podatki izmišljeni
(»Specialist 01« ipd.) in obstajata še testna računa `vodja@urnik-uc.test` (urednik urnika) in
`specializant@urnik-uc.test`.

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

Testi skozi brskalnik pokrivajo: A prijavo in registracijo, B prošnje za odsotnost in prošnje po roku,
C urnik, D menjave, F pravice dostopa, G vabila, deljenje, plačo in začetno stanje ter preklik vseh strani in gumbov za vsako vlogo
(namizje in telefon).

## Objava na Netlify

1. Na netlify.com izberi **Add new site › Import an existing project › GitHub** in ta repozitorij.
2. Nastavitve gradnje se preberejo iz `netlify.toml` (ukaz `npm run build:server`, mapa `dist-server`).
3. Pritisni **Deploy**. Podatki se shranjujejo v Netlify Blobs, brez dodatnih nastavitev.
4. Neobvezno: v **Site configuration › Environment variables** dodaj `DATABASE_URL` (Postgres v EU),
   potem se podatki shranjujejo v bazo. Za e-pošto dodaj `RESEND_API_KEY` in `MAIL_FROM`. Skrivnosti se vpisujejo samo tam, nikoli v kodo ali klepet.

## Prava raba (brez demo podatkov)

V nastavitvah gostitelja (**Site configuration › Environment variables**) nastavi, preden aplikacijo prvič odpreš:

- `UC_DEMO` = `0`: ne ustvarijo se demo osebe ne testni računi, samo šifranti (enote, vrste izmen, prazniki).
- `ADMIN_EMAIL` in `ADMIN_PASSWORD`: prvi administrator. Geslo po prvi prijavi zamenjaj v Profilu.
- `VITE_DEMO_LOGINS` = `0`: prijavna stran ne kaže testnih računov.

Dokler `UC_DEMO` ni `0`, so v aplikaciji testni računi z javno znanim geslom: taka postavitev je samo za ogled.
Če je bila aplikacija že odprta v demo načinu, je treba shrambo izprazniti (nova postavitev ali nova baza).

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
- Zaščita pred ugibanjem gesel: po 8 napačnih poskusih z iste naprave 10 minut premora; omejitve števila registracij in sprememb.
- Sprememba ali ponastavitev gesla odjavi vse druge naprave tega računa.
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
- Odjemalec prejme celotno kopijo podatkov, ki jih oseba sme videti, in jo osvežuje vsakih 30 sekund ter po vsaki shranjeni spremembi.
  Za nekaj sto oseb je to dovolj; za več bi bilo treba prenašati samo spremembe.
- Priloge (PDF plačilne liste, priloge zahtev) so do 1 MB in so shranjene v zapisih; pri več deset prilogah na
  osebo bo treba datoteke preseliti v ločeno shrambo (odgovor funkcije je omejen na približno 6 MB).
- Nastavitve obvestil po dogodkih in tihe ure v Profilu še ne vplivajo na potisna obvestila in e-pošto.
- Administrator lahko z enkratno povezavo nastavi geslo komurkoli (zapisano v dnevniku); to je namenoma, ker ni e-pošte.
- Sprememba dveh ljudi na istem zapisu: druga se zavrne s sporočilom in prikaže se novo stanje.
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
