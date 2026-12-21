-- 0001_schema.sql
-- Schema for the UKC emergency-centre rota app. Mirrors `Tables` in src/domain/types.ts.
-- Conventions: snake_case columns, text ids (the app generates them), `date` for days,
-- `timestamptz` for moments, `text[]` for id lists, `jsonb` for flexible blobs.
-- Renamed because of SQL keywords: absences.from/to -> date_from/date_to,
-- wishes.from/to -> time_from/time_to, start/end -> start_time/end_time (shift_types, posts),
-- group -> coverage_group (shift_types, coverage_rules).
-- Hours, obligation and balance are NOT stored (computed in the app). No payslips here.
-- Requires Supabase Auth (schema `auth`, `auth.users`, `auth.uid()`).

create schema if not exists app;

-- ---------------------------------------------------------------- reference data

create table public.units (
  id     text primary key check (id in ('EZB','EZP','MK','POD','PRIP')),
  name   text not null,
  layout text not null check (layout in ('people','posts'))
);

create table public.shift_types (
  id              text primary key,                 -- equals code in the app
  code            text not null unique,
  name            text not null,
  unit            text references public.units(id),
  kind            text not null check (kind in ('shift','absence','other')),
  start_time      text check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time        text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  weekend_start_time text check (weekend_start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  weekend_end_time   text check (weekend_end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  credit_hours    numeric(5,2) not null check (credit_hours >= 0),
  is_night        boolean not null default false,
  coverage_group  text not null,
  color           text not null,
  assumption      boolean
);

create table public.coverage_rules (
  id             text primary key,
  unit           text not null references public.units(id),
  coverage_group text not null,
  day_type       text not null check (day_type in ('all','weekday','weekend_holiday')),
  min            integer not null check (min >= 0),
  max            integer check (max is null or max >= min),
  assumption     boolean
);
create index coverage_rules_unit_idx on public.coverage_rules (unit);

create table public.holidays (
  id   text primary key,
  date date not null unique,
  name text not null
);

create table public.periods (
  id            text primary key,
  month         text not null unique check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  wish_deadline date not null,
  status        text not null check (status in ('collecting','locked','draft','published'))
);

create table public.posts (
  id         text primary key,
  unit       text not null references public.units(id),
  label      text not null,
  section    text not null,
  start_time text check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time   text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  code       text not null references public.shift_types(code) on update cascade,
  "order"    integer not null,
  assumption boolean
);
create index posts_unit_idx on public.posts (unit, "order");

-- ---------------------------------------------------------------- people and accounts

create table public.persons (
  id                 text primary key,
  first_name         text not null,
  last_name          text not null,
  display_name       text not null,
  email              text not null,
  category           text not null check (category in
                       ('specialist','specializant','rotating_specializant','sekundarij','pripravnik','guest')),
  employment_pct     numeric(5,2) not null check (employment_pct between 0 and 100),
  units              text[] not null default '{}' check (units <@ array['EZB','EZP','MK','POD','PRIP']),
  independent        boolean not null default false,
  mentor_id          text references public.persons(id) deferrable initially deferred,
  active             boolean not null default true,
  phone              text,
  rotation_from      date,
  rotation_to        date,
  home_institution   text,
  notification_prefs jsonb,
  rostered           boolean,                        -- null = rostered
  schedule_note      text,
  annual_leave_days  numeric(5,1) check (annual_leave_days is null or annual_leave_days >= 0),
  avatar             jsonb check (avatar is null or (
                       (avatar->>'kind' = 'preset' and avatar ? 'id')
                       or (avatar->>'kind' = 'upload' and avatar ? 'dataUrl' and length(avatar->>'dataUrl') <= 200000))),
  share_contact      boolean not null default true,  -- phone and e-mail visible to other employees (person_directory)
  title              text check (title is null or length(title) <= 80),
  preferred_contact  text check (preferred_contact is null or preferred_contact in ('phone','email','both'))
);
create index persons_units_idx on public.persons using gin (units);

create table public.accounts (
  id            text primary key,
  person_id     text not null unique references public.persons(id) on delete cascade,
  auth_user_id  uuid unique references auth.users(id) on delete set null,
  email         text not null,
  status        text not null check (status in ('invited','pending_approval','active','disabled')),
  roles         text[] not null default '{}'
                  check (roles <@ array['superadmin','unit_editor','head','employee','rotating']),
  editor_of     text[] not null default '{}' check (editor_of <@ array['EZB','EZP','MK','POD','PRIP']),
  created_at    timestamptz not null default now(),
  invited_by    text references public.persons(id),
  decided_by    text references public.persons(id),
  decided_at    timestamptz,
  rejected      boolean,
  check ('unit_editor' = any (roles) or cardinality(editor_of) = 0)
);
create unique index accounts_email_idx on public.accounts (lower(email));

-- ---------------------------------------------------------------- wishes

create table public.wishes (
  id        text primary key,
  person_id text not null references public.persons(id) on delete cascade,
  date      date not null,
  type      text not null check (type in ('WD','WN','X','XD','XN','F','LD','SI','BS','EXT','MENTOR')),
  priority  text not null check (priority in ('must','nice')),
  alt_group text,
  time_from text check (time_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  time_to   text check (time_to ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  label     text,
  note      text                                   -- owner and superadmin only (see 0002)
);
create index wishes_person_date_idx on public.wishes (person_id, date);
create index wishes_date_idx on public.wishes (date);

create table public.standing_wishes (
  id           text primary key,
  person_id    text not null references public.persons(id) on delete cascade,
  weekday      smallint check (weekday between 0 and 6),   -- 0 = Monday; null = every day
  weekend_only boolean,
  type         text not null check (type in ('WD','WN','X','XD','XN','F','LD','SI','BS','EXT','MENTOR')),
  note         text,
  except_dates date[]
);
create index standing_wishes_person_idx on public.standing_wishes (person_id);

create table public.wish_submissions (
  id                  text primary key,
  person_id           text not null references public.persons(id) on delete cascade,
  month               text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status              text not null check (status in ('draft','submitted')),
  submitted_at        timestamptz,
  wanted_day_shifts   integer check (wanted_day_shifts is null or wanted_day_shifts >= 0),
  wanted_night_shifts integer check (wanted_night_shifts is null or wanted_night_shifts >= 0),
  no_overtime         boolean,
  away_whole_month    boolean,
  free_text           text,                          -- the single note "Opomba za admina": owner and superadmin only (see 0002)
  unlock_snapshot     jsonb,                         -- wishes as submitted, kept while the person edits after "Odkleni in uredi"
  unlocked_at         timestamptz,
  unique (person_id, month)
);
create index wish_submissions_month_idx on public.wish_submissions (month);

-- ---------------------------------------------------------------- schedule

create table public.versions (
  id           text primary key,
  month        text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  unit         text not null references public.units(id),
  status       text not null check (status in ('draft','review','published')),
  number       integer not null check (number >= 1),
  created_by   text not null references public.persons(id),
  created_at   timestamptz not null default now(),
  published_at timestamptz,
  unique (month, unit, number)
);
create index versions_month_unit_idx on public.versions (month, unit, status);

create table public.assignments (
  id         text primary key,
  version_id text not null references public.versions(id) on delete cascade,
  person_id  text not null references public.persons(id),
  date       date not null,
  code       text not null references public.shift_types(code) on update cascade,
  post       text references public.posts(id),
  locked     boolean,
  source     text not null check (source in ('manual','import','generator','swap'))
);
create index assignments_person_date_idx on public.assignments (person_id, date);
create index assignments_version_date_idx on public.assignments (version_id, date);

create table public.absences (
  id            text primary key,
  person_id     text not null references public.persons(id) on delete cascade,
  type          text not null check (type in ('LD','SI','KU','BS','ŠD','OTHER')),
  date_from     date not null,
  date_to       date not null,
  status        text not null check (status in ('requested','approved','rejected')),
  note          text,                                -- reason; owner and superadmin only (see 0002)
  created_at    timestamptz not null default now(),
  entered_by    text references public.persons(id),
  decided_by    text references public.persons(id),
  decided_at    timestamptz,
  decision_note text,
  check (date_to >= date_from)
);
create index absences_person_dates_idx on public.absences (person_id, date_from, date_to);
create index absences_status_idx on public.absences (status);

create table public.swaps (
  id            text primary key,
  type          text not null check (type in ('swap','takeover','market')),
  requester_id  text not null references public.persons(id),
  from_date     date not null,
  from_code     text not null,
  counterpart_id text references public.persons(id),
  to_date       date,
  to_code       text,
  status        text not null check (status in
                  ('waiting_counterpart','waiting_admin','approved','rejected','cancelled')),
  note          text,
  created_at    timestamptz not null default now(),
  check_note    text,
  decided_by    text,                                -- person id or 'system'
  decided_at    timestamptz,
  decision_note text
);
create index swaps_requester_idx on public.swaps (requester_id, status);
create index swaps_counterpart_idx on public.swaps (counterpart_id, status);
create index swaps_market_idx on public.swaps (status) where type = 'market';

create table public.open_shifts (
  id             text primary key,
  version_id     text not null references public.versions(id) on delete cascade,
  date           date not null,
  code           text not null,
  post           text references public.posts(id),
  from_person_id text not null references public.persons(id),
  reason         text not null check (reason in ('sick','absence')),
  absence_id     text references public.absences(id) on delete set null,
  status         text not null check (status in ('open','filled','cancelled')),
  offered_to     text[] not null default '{}',
  filled_by      text references public.persons(id),
  created_at     timestamptz not null default now(),
  filled_at      timestamptz
);
create index open_shifts_version_idx on public.open_shifts (version_id, date);
create index open_shifts_offered_idx on public.open_shifts using gin (offered_to);

-- ---------------------------------------------------------------- notifications and audit

create table public.notifications (
  id         text primary key,
  person_id  text not null references public.persons(id) on delete cascade,
  kind       text not null,
  text       text not null,
  read       boolean not null default false,
  created_at timestamptz not null default now(),
  link       text
);
create index notifications_person_idx on public.notifications (person_id, read, created_at desc);

create table public.audit (
  id       text primary key,
  at       timestamptz not null default now(),
  actor_id text not null references public.persons(id),
  action   text not null,
  detail   text not null
);
create index audit_at_idx on public.audit (at desc);
create index audit_actor_idx on public.audit (actor_id);

-- ---------------------------------------------------------------- identity helpers
-- SECURITY DEFINER so they can read `accounts` although it is under FORCE RLS
-- (the migration owner must have BYPASSRLS: `postgres` on Supabase does).
-- Only ACTIVE accounts count: invited/pending/disabled users get no privileges.

create function app.current_person_id() returns text
language sql stable security definer set search_path = ''
as $$
  select a.person_id from public.accounts a
  where a.auth_user_id = auth.uid() and a.status = 'active'
$$;

create function app.has_role(p_role text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.accounts a
    where a.auth_user_id = auth.uid() and a.status = 'active' and p_role = any (a.roles))
$$;

create function app.is_superadmin() returns boolean
language sql stable security definer set search_path = ''
as $$ select app.has_role('superadmin') $$;

-- Signed in with an active account.
create function app.is_member() returns boolean
language sql stable security definer set search_path = ''
as $$ select app.current_person_id() is not null $$;

-- Is the user a unit editor of this unit?
create function app.editor_of(p_unit text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.accounts a
    where a.auth_user_id = auth.uid() and a.status = 'active'
      and 'unit_editor' = any (a.roles) and p_unit = any (a.editor_of))
$$;

-- Is the user an editor of at least one of these units?
create function app.editor_of_any(p_units text[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.accounts a
    where a.auth_user_id = auth.uid() and a.status = 'active'
      and 'unit_editor' = any (a.roles) and a.editor_of && p_units)
$$;

-- Is the user an editor of one of the units the person may work in?
create function app.editor_of_person(p_person text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.persons p where p.id = p_person and app.editor_of_any(p.units))
$$;

-- Is the user an editor of the unit of this schedule version?
create function app.editor_of_version(p_version text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.versions v where v.id = p_version and app.editor_of(v.unit))
$$;

revoke all on function app.current_person_id(), app.has_role(text), app.is_superadmin(), app.is_member(),
  app.editor_of(text), app.editor_of_any(text[]), app.editor_of_person(text), app.editor_of_version(text)
  from public;
