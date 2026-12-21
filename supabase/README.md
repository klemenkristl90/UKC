# Podatkovna baza (Postgres / Supabase)

Temelj za priklop aplikacije na strežnik. Aplikacija zaenkrat še teče na `localStorage` (`src/data/db.ts`).

## Datoteke
- `migrations/0001_schema.sql` – tabele, omejitve, indeksi, funkcije `app.current_person_id()`, `app.has_role()`, `app.is_superadmin()`, `app.editor_of()`.
- `migrations/0002_rls.sql` – RLS (`enable` + `force`) na vseh tabelah, pogledi, funkcije `claim_account()`, `register_self()`, `audit_log()`.
- `migrations/0003_sick_reports.sql` – tabela `sick_reports` (prijave nenapovedane bolniške; bereta samo oseba in superadmin) z RLS.
- `seed/seed.sql` – anonimizirani demo podatki, **generiran**: `npx tsx scripts/build-seed-sql.ts` (test preveri, da ni zastarel).
- `tests/rls.test.ts` – testi pravil na PGlite (`npm test`).

## Postopek
1. Na supabase.com ustvari projekt, **regija EU** (npr. Frankfurt).
2. Migracije: `supabase link --project-ref <ref>` in `supabase db push`, ali po vrsti prilepi `0001`, `0002` in `0003` v SQL editor.
3. Seed (samo demo, ne za produkcijo): prilepi `seed/seed.sql` v SQL editor (teče kot `postgres`, ki obide RLS).
4. Spremenljivke okolja aplikacije: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Ključ `service_role` se **nikoli** ne da v aplikacijo ali repozitorij.

## Povezava uporabnikov z računi
Račun je vrstica v `accounts` (vloge, `editor_of`). Uporabnik v Supabase Auth se poveže z `accounts.auth_user_id`:
- povabljen: admin ustvari `accounts` z e-naslovom, uporabnik se prijavi in potrdi e-pošto, aplikacija pokliče `select public.claim_account()` (poveže po potrjenem e-naslovu, `invited` -> `active`);
- samoregistracija: `select public.register_self('Ime', 'Priimek')` ustvari nerazporejeno osebo in račun `pending_approval`; admin odobri;
- ročno: `update accounts set auth_user_id = '<uuid iz auth.users>' where person_id = '...'`.
Brez računa v stanju `active` uporabnik ne vidi ničesar.

## Pravila dostopa (povzetek)
Tabele z zasebnimi stolpci (`persons`, `absences`, `wishes`, `standing_wishes`, `wish_submissions`, `open_shifts`; opombe želja in oddaje vidita samo lastnik in superadmin): osnovna tabela samo lastnik/admin, širši krog bere **poglede** `person_directory`, `absence_overview`, `submission_overview`, `wish_overview`, `standing_wish_overview`, `open_shift_offers`; piše se v osnovne tabele. Revizijsko sled piše samo `audit_log(action, detail)`.

Predpostavke (označene `ASSUMPTION` v 0002): predstojnik bere objavljene in pregledne različice, ne osnutkov; urejevalec ne vidi razlogov odsotnosti (`ROLE_GRANTS` mu jih daje); urejevalec sme popravljati tudi objavljene različice svoje enote in jih objavljati; vsak član sme vstavljati obvestila drugim; ni zaklepa želja po roku; vabilo šteje kot odobritev.

## Priklop aplikacije (načrt, brez implementacije)
Adapter za `src/data/db.ts` z istim API-jem `list/get/upsert/remove/replace/subscribe/useTable`:
- **Preslikava**: camelCase <-> snake_case (`toDbRow` v `scripts/build-seed-sql.ts`; izjeme: absences `from/to` -> `date_from/date_to`, wishes `from/to` -> `time_from/time_to`, `start/end` -> `start_time/end_time`, `group` -> `coverage_group`). Branje iz pogledov (`person_directory` ...), pisanje v osnovne tabele; manjkajoči (nullani) stolpci so `undefined`.
- **Hidracija**: ob prijavi naloži vse tabele (po mesecu za `wishes`, `assignments`, `absences`) v isti `state`, `useTable` ostane `useSyncExternalStore`. Do konca hidracije prikaži nalagalnik.
- **Optimistično pisanje**: `upsert/remove/replace` takoj spremenijo lokalno stanje, nato pošljejo `upsert`/`delete`/pakete; ob napaki (RLS `42501`) povrni stanje in pokaži slovensko sporočilo. `replace` kot diff (brisanje manjkajočih + upsert).
- **Realtime**: Supabase Realtime kanal na tabelo, dogodki posodobijo `state` in pokličejo `listeners`; lastne odmeve loči po `id` in času.
- **Seja**: `src/auth/session.tsx` na Supabase Auth + `claim_account()`; vloge iz `accounts`.
- **Manjka na strežniku** (zdaj ga odjemalec dela sam, RLS tega ne dovoli): samodejna odobritev menjave in zapis v `assignments`, prevzem odprte izmene, obvestila drugim osebam (zdaj dovoljeno vsem članom), seznam `superadmin` za obvestila. Rešitev: `security definer` funkcije (RPC) ali Edge Functions. Poleg tega: izvoz/PDF, nalaganje datotek in plačilne liste niso v shemi.

## Omejitve testov
PGlite je en sam sistemski uporabnik z lastno vlogo `authenticated`; `auth` shema je minimalna posnemava (`auth.users`, `auth.uid()`). Realtime, PostgREST in Supabase Auth se ne preizkušajo.
