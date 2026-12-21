-- 0004_payslips.sql
-- Payslips (app table `payslips`). Personal and sensitive: ONLY the owner reads and writes them.
-- Not even the superadmin can read other people's payslips (decision of 21. 12. 2026: everybody sees only their own).

create table public.payslips (
  id            text primary key,
  person_id     text not null references public.persons(id) on delete cascade,
  month         text not null check (month ~ '^\d{4}-\d{2}$'),
  gross         numeric not null default 0,
  net           numeric not null default 0,
  contributions numeric not null default 0,
  income_tax    numeric not null default 0,
  allowances    numeric not null default 0,
  travel        numeric not null default 0,
  meal          numeric not null default 0,
  one_off       numeric not null default 0,
  note          text,
  source        text not null check (source in ('manual','upload','import')),
  file_name     text,
  file_data     text,                                  -- PDF as data URL; move to storage later
  created_at    timestamptz not null default now(),
  unique (person_id, month)
);

alter table public.payslips enable row level security;
alter table public.payslips force row level security;
grant select, insert, update, delete on public.payslips to authenticated;

create policy payslips_own on public.payslips for all to authenticated
  using (person_id = (select app.current_person_id()))
  with check (person_id = (select app.current_person_id()));
