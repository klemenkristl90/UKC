-- 0002_rls.sql
-- Row level security. Rules come from src/domain/permissions.ts (ROLE_GRANTS and the can*() helpers)
-- and from what the modules already do. Where the two disagree, the stricter reading is used and
-- marked "ASSUMPTION" (listed again in supabase/README.md).
--
-- Pattern for tables with private columns (persons, absences, wish_submissions, open_shifts):
--   * the BASE table is readable only by the owner / admin (whole row, private columns included);
--   * a VIEW (security definer, i.e. owned by the migration role) gives wider readers the allowed
--     rows with private columns nulled. The app reads the views, writes the base tables.
--
-- Everything is deny-by-default: no policy = no access. `anon` gets nothing at all.

-- ---------------------------------------------------------------- privileges

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon;
grant usage on schema app to authenticated;
grant execute on function app.current_person_id(), app.has_role(text), app.is_superadmin(), app.is_member(),
  app.editor_of(text), app.editor_of_any(text[]), app.editor_of_person(text), app.editor_of_version(text)
  to authenticated;

do $$
declare t text;
begin
  foreach t in array array['units','persons','accounts','shift_types','coverage_rules','holidays','periods',
    'wishes','standing_wishes','wish_submissions','versions','assignments','absences','swaps',
    'notifications','audit','posts','open_shifts']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- reference data
-- Rule: everyone signed in reads codes lists; only superadmin writes (settings.manage).

do $$
declare t text;
begin
  foreach t in array array['units','shift_types','coverage_rules','holidays','periods','posts']
  loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (app.is_member())',
      t || '_select_member', t);
    execute format('create policy %I on public.%I for all to authenticated using (app.is_superadmin()) with check (app.is_superadmin())',
      t || '_write_admin', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- persons

grant select, insert, update, delete on public.persons to authenticated;

-- Owner and superadmin read the whole row (phone, notification_prefs ...). Others use person_directory.
create policy persons_select_own_or_admin on public.persons for select to authenticated
  using (id = (select app.current_person_id()) or app.is_superadmin());
-- users.manage / profile.edit_employment: only superadmin creates and deletes people.
create policy persons_insert_admin on public.persons for insert to authenticated
  with check (app.is_superadmin());
create policy persons_delete_admin on public.persons for delete to authenticated
  using (app.is_superadmin());
-- profile.edit_contact: the owner edits own row (columns limited by the guard trigger); superadmin edits all.
create policy persons_update_own_or_admin on public.persons for update to authenticated
  using (id = (select app.current_person_id()) or app.is_superadmin())
  with check (id = (select app.current_person_id()) or app.is_superadmin());

create function app.guard_person_update() returns trigger
language plpgsql set search_path = ''
as $$
declare
  allowed text[] := array['first_name','last_name','display_name','email','phone','notification_prefs','avatar','share_contact','title','preferred_contact'];
begin
  if current_user not in ('authenticated','anon') or app.is_superadmin() then return new; end if;
  -- rotation_profile.edit (own): home institution and rotation period for rotating staff.
  if app.has_role('rotating') then
    allowed := allowed || array['home_institution','rotation_from','rotation_to'];
  end if;
  if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'Spreminjanje teh podatkov je dovoljeno samo administratorju.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger persons_guard before update on public.persons
  for each row execute function app.guard_person_update();

-- Directory for pickers and grids. Basic data for every signed-in user; sensitive columns by rule:
--   phone, email: only when the person shares them (share_contact, default true), always for the owner and superadmin
--   employment_pct: owner, superadmin, editor of one of the person's units
--   schedule_note: superadmin and unit editors only ("visible to editors only")
--   annual_leave_days: owner and superadmin (balance rule, canSeeBalance)
--   notification_prefs: not in the view at all (base table, owner/superadmin)
create view public.person_directory with (security_invoker = false) as
select p.id, p.first_name, p.last_name, p.display_name, p.category, p.units, p.independent,
       p.mentor_id, p.active, p.rostered, p.rotation_from, p.rotation_to, p.home_institution,
       p.avatar, p.share_contact, p.title, p.preferred_contact,
       case when p.share_contact or p.id = app.current_person_id() or app.is_superadmin()
            then p.email end as email,
       case when p.share_contact or p.id = app.current_person_id() or app.is_superadmin()
            then p.phone end as phone,
       case when p.id = app.current_person_id() or app.is_superadmin() or app.editor_of_any(p.units)
            then p.employment_pct end as employment_pct,
       case when app.is_superadmin() or app.editor_of_any(p.units) then p.schedule_note end as schedule_note,
       case when p.id = app.current_person_id() or app.is_superadmin() then p.annual_leave_days end as annual_leave_days
from public.persons p
where app.is_member();
grant select on public.person_directory to authenticated;

-- ---------------------------------------------------------------- accounts

grant select, insert, update, delete on public.accounts to authenticated;

-- Own account (roles, editor_of) so the app knows who the user is; superadmin sees all.
create policy accounts_select_own_or_admin on public.accounts for select to authenticated
  using (auth_user_id = auth.uid() or app.is_superadmin());
-- users.manage: roles, status, units, links to auth users are changed by superadmin only.
create policy accounts_write_admin on public.accounts for all to authenticated
  using (app.is_superadmin()) with check (app.is_superadmin());

-- Link the signed-in auth user to the pre-created (invited) account with the same CONFIRMED e-mail.
create function public.claim_account() returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_email  text;
  v_person text;
begin
  if auth.uid() is null then
    raise exception 'Niste prijavljeni.' using errcode = '42501';
  end if;
  select a.person_id into v_person from public.accounts a where a.auth_user_id = auth.uid();
  if v_person is not null then return v_person; end if;
  select u.email into v_email from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'E-naslov še ni potrjen.' using errcode = '42501';
  end if;
  -- ASSUMPTION: an invitation counts as approval (invited -> active); pending_approval stays pending.
  update public.accounts a
     set auth_user_id = auth.uid(),
         status = case when a.status = 'invited' then 'active' else a.status end
   where lower(a.email) = lower(v_email) and a.auth_user_id is null
     and a.status in ('invited','pending_approval','active')
  returning a.person_id into v_person;
  if v_person is null then
    raise exception 'Za ta e-naslov ni povabila ali računa. Obrnite se na administratorja.' using errcode = 'P0002';
  end if;
  return v_person;
end $$;

-- Self-registration: creates an inactive, non-rostered person and a pending account. Admin approves later.
create function public.register_self(p_first_name text, p_last_name text, p_category text default 'specialist')
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_email  text;
  v_person text := 'self_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12);
begin
  if auth.uid() is null then
    raise exception 'Niste prijavljeni.' using errcode = '42501';
  end if;
  select u.email into v_email from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'E-naslov še ni potrjen.' using errcode = '42501';
  end if;
  if exists (select 1 from public.accounts a where a.auth_user_id = auth.uid() or lower(a.email) = lower(v_email)) then
    raise exception 'Račun že obstaja.' using errcode = '23505';
  end if;
  insert into public.persons (id, first_name, last_name, display_name, email, category, employment_pct,
                              units, independent, active, rostered)
  values (v_person, p_first_name, p_last_name, p_first_name || ' ' || p_last_name, v_email, p_category,
          100, '{}', false, false, false);
  insert into public.accounts (id, person_id, auth_user_id, email, status, roles, editor_of, created_at)
  values ('acc_' || v_person, v_person, auth.uid(), v_email, 'pending_approval', '{employee}', '{}', now());
  return v_person;
end $$;

revoke all on function public.claim_account(), public.register_self(text, text, text) from public, anon;
grant execute on function public.claim_account(), public.register_self(text, text, text) to authenticated;

-- ---------------------------------------------------------------- wishes
-- wishes.write: own / all (superadmin). wishes.read: own / all on the BASE tables; editors of the person's unit read
-- the wishes through the views wish_overview / standing_wish_overview, which hide every note (notes: owner + superadmin).
-- ASSUMPTION: no lock after the wish deadline in RLS (the app checks periods.status); add later if needed.

grant select, insert, update, delete on public.wishes, public.standing_wishes to authenticated;

create policy wishes_select on public.wishes for select to authenticated
  using (person_id = (select app.current_person_id()) or app.is_superadmin());
create policy wishes_write_own on public.wishes for all to authenticated
  using (person_id = (select app.current_person_id()))
  with check (person_id = (select app.current_person_id()));
create policy wishes_write_admin on public.wishes for all to authenticated
  using (app.is_superadmin()) with check (app.is_superadmin());

create policy standing_wishes_select on public.standing_wishes for select to authenticated
  using (person_id = (select app.current_person_id()) or app.is_superadmin());
create policy standing_wishes_write_own on public.standing_wishes for all to authenticated
  using (person_id = (select app.current_person_id()))
  with check (person_id = (select app.current_person_id()));
create policy standing_wishes_write_admin on public.standing_wishes for all to authenticated
  using (app.is_superadmin()) with check (app.is_superadmin());

-- Editors of the person's unit see the wishes (to colour the schedule) but never the notes.
create view public.wish_overview with (security_invoker = false) as
select w.id, w.person_id, w.date, w.type, w.priority, w.alt_group, w.time_from, w.time_to, w.label,
       case when w.person_id = app.current_person_id() or app.is_superadmin() then w.note end as note
from public.wishes w
where w.person_id = app.current_person_id() or app.is_superadmin() or app.editor_of_person(w.person_id);
grant select on public.wish_overview to authenticated;

create view public.standing_wish_overview with (security_invoker = false) as
select s.id, s.person_id, s.weekday, s.weekend_only, s.type, s.except_dates,
       case when s.person_id = app.current_person_id() or app.is_superadmin() then s.note end as note
from public.standing_wishes s
where s.person_id = app.current_person_id() or app.is_superadmin() or app.editor_of_person(s.person_id);
grant select on public.standing_wish_overview to authenticated;

-- wish_submissions: the BASE table (with the note free_text) is owner + superadmin only.
grant select, insert, update, delete on public.wish_submissions to authenticated;
create policy wish_submissions_own on public.wish_submissions for all to authenticated
  using (person_id = (select app.current_person_id()))
  with check (person_id = (select app.current_person_id()));
create policy wish_submissions_admin on public.wish_submissions for all to authenticated
  using (app.is_superadmin()) with check (app.is_superadmin());

-- Editors of the person's unit read submissions through this view, without the note.
create view public.submission_overview with (security_invoker = false) as
select s.id, s.person_id, s.month, s.status, s.submitted_at, s.wanted_day_shifts,
       s.wanted_night_shifts, s.no_overtime, s.away_whole_month,
       case when s.person_id = app.current_person_id() or app.is_superadmin() then s.free_text end as free_text
from public.wish_submissions s
where s.person_id = app.current_person_id() or app.is_superadmin() or app.editor_of_person(s.person_id);
grant select on public.submission_overview to authenticated;

-- ---------------------------------------------------------------- schedule versions and assignments

grant select, insert, update, delete on public.versions, public.assignments to authenticated;

-- schedule.read_published: everyone signed in. schedule.read_draft: superadmin all, editor own units.
-- ASSUMPTION: head reads published and in-review versions, not drafts (ROLE_GRANTS says all; the stricter
-- reading follows the product decision "head sees the version in review").
create policy versions_select on public.versions for select to authenticated
  using (
    (status = 'published' and app.is_member())
    or app.is_superadmin()
    or app.editor_of(unit)
    or (status = 'review' and app.has_role('head'))
  );
-- schedule.edit / schedule.publish: superadmin, editor of that unit (ASSUMPTION: editor publishes own unit).
create policy versions_write on public.versions for all to authenticated
  using (app.is_superadmin() or app.editor_of(unit))
  with check (app.is_superadmin() or app.editor_of(unit));

-- An assignment is visible exactly when its version is (the subquery runs under the versions policy above).
create policy assignments_select on public.assignments for select to authenticated
  using (exists (select 1 from public.versions v where v.id = assignments.version_id));
-- Writing: superadmin and editor of the version's unit. ASSUMPTION: editors may also change published versions
-- (post-publication corrections; the app logs them in the change log).
create policy assignments_write on public.assignments for all to authenticated
  using (app.is_superadmin() or app.editor_of_version(version_id))
  with check (app.is_superadmin() or app.editor_of_version(version_id));

-- ---------------------------------------------------------------- absences
-- BASE table: owner + superadmin (reason included; the superadmin also enters sick leave, sick.enter).
-- Unit editors read APPROVED absences through absence_overview, reason nulled.
-- ASSUMPTION: unit editors do NOT see absence reasons (ROLE_GRANTS gives 'unit'); the stricter reading is used.

grant select, insert, update, delete on public.absences to authenticated;

create policy absences_select_own_or_admin on public.absences for select to authenticated
  using (person_id = (select app.current_person_id()) or app.is_superadmin());
create policy absences_insert_own on public.absences for insert to authenticated
  with check (person_id = (select app.current_person_id()) and status = 'requested'
              and entered_by is null and decided_by is null and decided_at is null and decision_note is null);
create policy absences_update_own on public.absences for update to authenticated
  using (person_id = (select app.current_person_id()) and status = 'requested')
  with check (person_id = (select app.current_person_id()) and status = 'requested');
create policy absences_delete_own on public.absences for delete to authenticated
  using (person_id = (select app.current_person_id()) and status = 'requested');
-- absences.approve: superadmin decides everything.
create policy absences_admin on public.absences for all to authenticated
  using (app.is_superadmin()) with check (app.is_superadmin());

create function app.guard_absence_update() returns trigger
language plpgsql set search_path = ''
as $$
declare
  allowed text[] := array['type','date_from','date_to','note'];
begin
  if current_user not in ('authenticated','anon') or app.is_superadmin() then return new; end if;
  if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'Odločitve o odsotnosti lahko spremeni samo administrator.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger absences_guard before update on public.absences
  for each row execute function app.guard_absence_update();

create view public.absence_overview with (security_invoker = false) as
select a.id, a.person_id, a.type, a.date_from, a.date_to, a.status, a.created_at, a.entered_by,
       a.decided_by, a.decided_at,
       case when a.person_id = app.current_person_id() or app.is_superadmin() then a.note end as note,
       case when a.person_id = app.current_person_id() or app.is_superadmin() then a.decision_note end as decision_note
from public.absences a
where a.person_id = app.current_person_id()
   or app.is_superadmin()
   or (a.status = 'approved' and app.editor_of_person(a.person_id));
grant select on public.absence_overview to authenticated;

-- ---------------------------------------------------------------- swaps
-- swaps.request: own. Read: requester, counterpart, superadmin (change log); the open market for all.

grant select, insert, update, delete on public.swaps to authenticated;

create policy swaps_select on public.swaps for select to authenticated
  using (
    requester_id = (select app.current_person_id())
    or counterpart_id = (select app.current_person_id())
    or app.is_superadmin()
    or (type = 'market' and status = 'waiting_counterpart' and app.is_member())
  );
-- Only the initiator creates a request, and it starts waiting for the counterpart.
create policy swaps_insert_requester on public.swaps for insert to authenticated
  with check (requester_id = (select app.current_person_id()) and status = 'waiting_counterpart'
              and decided_by is null and decided_at is null);
-- Requester may cancel while the request is open.
create policy swaps_update_requester on public.swaps for update to authenticated
  using (requester_id = (select app.current_person_id()) and status in ('waiting_counterpart','waiting_admin'))
  with check (requester_id = (select app.current_person_id()) and status = 'cancelled');
-- Only the counterpart confirms (-> waiting_admin) or declines; any member may take an open market offer.
-- ASSUMPTION: automatic approval ('approved' by 'system') and writing the swapped assignments need a server
-- function later; until then the counterpart cannot set 'approved' directly.
create policy swaps_update_counterpart on public.swaps for update to authenticated
  using (
    status = 'waiting_counterpart' and requester_id <> (select app.current_person_id()) and
    (counterpart_id = (select app.current_person_id()) or (type = 'market' and counterpart_id is null))
  )
  with check (counterpart_id = (select app.current_person_id())
              and status in ('waiting_counterpart','waiting_admin','rejected'));
-- swaps.approve: superadmin.
create policy swaps_admin on public.swaps for all to authenticated
  using (app.is_superadmin()) with check (app.is_superadmin());

create function app.guard_swap_update() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user not in ('authenticated','anon') or app.is_superadmin() then return new; end if;
  if (new.type, new.requester_id, new.from_date, new.from_code, new.to_date, new.to_code, new.created_at)
     is distinct from
     (old.type, old.requester_id, old.from_date, old.from_code, old.to_date, old.to_code, old.created_at) then
    raise exception 'Vsebine menjave ni mogoče spremeniti.' using errcode = '42501';
  end if;
  -- A counterpart may be filled in only for an open market offer, and only with the caller.
  if new.counterpart_id is distinct from old.counterpart_id
     and not (old.counterpart_id is null and old.type = 'market' and new.counterpart_id = app.current_person_id()) then
    raise exception 'Nasprotne strani menjave ni mogoče spremeniti.' using errcode = '42501';
  end if;
  if new.decided_by is not null and new.decided_by is distinct from old.decided_by
     and new.decided_by <> app.current_person_id() then
    raise exception 'Odločitev lahko vpiše samo odločevalec.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger swaps_guard before update on public.swaps
  for each row execute function app.guard_swap_update();

-- ---------------------------------------------------------------- open shifts
-- BASE table: superadmin, editors of the version's unit. The reason and the
-- person who dropped out are health-related, so offered people read open_shift_offers instead.
-- ASSUMPTION: accepting an offer (status -> filled, assignment written) needs a server function later.

grant select, insert, update, delete on public.open_shifts to authenticated;

create policy open_shifts_select on public.open_shifts for select to authenticated
  using (app.is_superadmin() or app.editor_of_version(version_id));
create policy open_shifts_write on public.open_shifts for all to authenticated
  using (app.is_superadmin() or app.editor_of_version(version_id))
  with check (app.is_superadmin() or app.editor_of_version(version_id));

create view public.open_shift_offers with (security_invoker = false) as
select o.id, o.version_id, o.date, o.code, o.post, o.status, o.offered_to, o.created_at, o.filled_at,
       case when app.is_superadmin() or app.editor_of_version(o.version_id) then o.reason end as reason,
       case when app.is_superadmin() or app.editor_of_version(o.version_id) then o.from_person_id end as from_person_id
from public.open_shifts o
where app.is_superadmin() or app.editor_of_version(o.version_id)
   or (app.current_person_id() = any (o.offered_to) and o.status = 'open');
grant select on public.open_shift_offers to authenticated;

-- ---------------------------------------------------------------- notifications

grant select, insert, update, delete on public.notifications to authenticated;

-- Only the recipient reads, marks as read and deletes (not even the superadmin).
create policy notifications_own on public.notifications for select to authenticated
  using (person_id = (select app.current_person_id()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (person_id = (select app.current_person_id()))
  with check (person_id = (select app.current_person_id()));
create policy notifications_delete_own on public.notifications for delete to authenticated
  using (person_id = (select app.current_person_id()));
-- ASSUMPTION: the app creates notifications for other people from the client (swap requests ...), so every
-- member may insert. Replace with triggers or functions when a server side exists.
create policy notifications_insert_member on public.notifications for insert to authenticated
  with check (app.is_member());

-- ---------------------------------------------------------------- audit
-- audit.read: superadmin. Nobody writes directly (no insert/update/delete grant):
-- every signed-in user appends through audit_log(), which fixes actor and time.

grant select on public.audit to authenticated;
create policy audit_select on public.audit for select to authenticated
  using (app.is_superadmin());

create function public.audit_log(p_action text, p_detail text) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_id text := 'aud_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
begin
  if app.current_person_id() is null then
    raise exception 'Niste prijavljeni.' using errcode = '42501';
  end if;
  insert into public.audit (id, at, actor_id, action, detail)
  values (v_id, now(), app.current_person_id(), p_action, p_detail);
  return v_id;
end $$;
revoke all on function public.audit_log(text, text) from public, anon;
grant execute on function public.audit_log(text, text) to authenticated;
