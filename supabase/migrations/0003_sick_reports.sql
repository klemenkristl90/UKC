-- 0003_sick_reports.sql
-- Unannounced sick leave reports (app table `sickReports`). The report goes to the superadmin at once;
-- the schedule changes only after the superadmin confirms (the app then writes BS and the replacement).
-- Health-related: only the person and the superadmin read; nobody else, not even editors or the head.

create table public.sick_reports (
  id            text primary key,
  person_id     text not null references public.persons(id) on delete cascade,
  reported_by   text not null references public.persons(id),
  date_from     date not null,
  date_to       date not null,
  shifts        jsonb not null default '[]',           -- [{date, code, post?}] at the time of the report
  status        text not null check (status in ('reported','confirmed','rejected')),
  created_at    timestamptz not null default now(),
  decided_by    text references public.persons(id),
  decided_at    timestamptz,
  decision_note text,
  resolution    jsonb,                                 -- decision per shift when confirmed
  check (date_to >= date_from)
);
create index sick_reports_person_idx on public.sick_reports (person_id, status);
create index sick_reports_status_idx on public.sick_reports (status);

alter table public.sick_reports enable row level security;
alter table public.sick_reports force row level security;
grant select, insert, update, delete on public.sick_reports to authenticated;

create policy sick_reports_select on public.sick_reports for select to authenticated
  using (person_id = (select app.current_person_id()) or app.is_superadmin());
-- A person reports for himself (status reported only); the superadmin may enter a report for anybody.
create policy sick_reports_insert_own on public.sick_reports for insert to authenticated
  with check (person_id = (select app.current_person_id()) and reported_by = person_id and status = 'reported'
              and decided_by is null and resolution is null);
-- The reporter withdraws a report nobody has decided yet.
create policy sick_reports_delete_own on public.sick_reports for delete to authenticated
  using (person_id = (select app.current_person_id()) and status = 'reported');
create policy sick_reports_admin on public.sick_reports for all to authenticated
  using (app.is_superadmin()) with check (app.is_superadmin());
