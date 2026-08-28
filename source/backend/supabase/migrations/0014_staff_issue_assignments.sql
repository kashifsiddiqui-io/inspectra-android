-- Inspectra staff assignment cards for institute-scoped Live Issues.
-- Run after 0013_planned_integration_demo.sql.

create table if not exists public.staff_issue_assignments (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null unique references public.issues(id) on delete cascade,
  institute_id uuid not null references public.institutes(id) on delete cascade,
  staff_id uuid not null references public.profiles(id) on delete restrict,
  assigned_by uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'assigned' check (status in ('assigned', 'in_progress', 'fixed')),
  public_contact_phone text not null check (public_contact_phone ~ '^[0-9+() -]{7,24}$'),
  assignment_note text not null default '' check (char_length(assignment_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists staff_issue_assignments_institute_status_idx
  on public.staff_issue_assignments (institute_id, status, updated_at desc);

alter table public.staff_issue_assignments enable row level security;

drop policy if exists "institute members read staff issue assignments" on public.staff_issue_assignments;
create policy "institute members read staff issue assignments"
on public.staff_issue_assignments for select to authenticated
using (
  public.is_institute_member(institute_id)
  or public.is_platform_role(array['pmu'::public.app_role, 'inspector'::public.app_role, 'dosje_admin'::public.app_role])
);

-- Assignment changes are written only through the guarded RPC below.
drop policy if exists "no direct staff issue assignment writes" on public.staff_issue_assignments;

alter table public.issue_comments drop constraint if exists issue_comments_comment_kind_check;
alter table public.issue_comments add constraint issue_comments_comment_kind_check
  check (comment_kind in ('reflection', 'repost', 'work_done', 'verification', 'assignment'));

create or replace function public.assign_my_issue(
  target_issue uuid,
  new_contact_phone text,
  new_status text default 'assigned',
  new_note text default null
)
returns public.staff_issue_assignments
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.issues;
  caller public.profiles;
  result public.staff_issue_assignments;
  clean_phone text := nullif(btrim(coalesce(new_contact_phone, '')), '');
  clean_note text := nullif(btrim(coalesce(new_note, '')), '');
  clean_status text := lower(btrim(coalesce(new_status, 'assigned')));
  status_label text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if clean_status not in ('assigned', 'in_progress', 'fixed') then raise exception 'ASSIGNMENT_STATUS_INVALID'; end if;
  if clean_phone is null or clean_phone !~ '^[0-9+() -]{7,24}$' then raise exception 'WORK_CONTACT_INVALID'; end if;
  if char_length(coalesce(clean_note, '')) > 500 then raise exception 'ASSIGNMENT_NOTE_TOO_LONG'; end if;

  select * into target from public.issues where id = target_issue for update;
  if target.id is null then raise exception 'Issue not found'; end if;

  select * into caller from public.profiles where id = auth.uid();
  if caller.role not in ('staff', 'institute_admin', 'pmu', 'inspector', 'dosje_admin') then
    raise exception 'Verified staff access required';
  end if;
  if not public.is_institute_member(target.institute_id) and caller.role not in ('pmu', 'inspector', 'dosje_admin') then
    raise exception 'Institute access required';
  end if;
  if caller.role = 'staff' and not exists (
    select 1 from public.institute_memberships m
    where m.institute_id = target.institute_id and m.user_id = auth.uid()
      and m.status = 'approved' and m.role = 'staff'
  ) then raise exception 'Verified staff membership required'; end if;

  insert into public.staff_issue_assignments (
    issue_id, institute_id, staff_id, assigned_by, status, public_contact_phone, assignment_note, updated_at
  ) values (
    target.id, target.institute_id, auth.uid(), auth.uid(), clean_status, clean_phone, coalesce(clean_note, ''), now()
  ) on conflict (issue_id) do update set
    staff_id = excluded.staff_id,
    assigned_by = excluded.assigned_by,
    status = excluded.status,
    public_contact_phone = excluded.public_contact_phone,
    assignment_note = excluded.assignment_note,
    updated_at = now()
  returning * into result;

  update public.issues
  set status = case clean_status when 'assigned' then 'assigned'::public.issue_status when 'in_progress' then 'in_progress'::public.issue_status else 'fixed'::public.issue_status end,
      live_until = greatest(live_until, now() + interval '24 hours'),
      updated_at = now()
  where id = target.id;

  status_label := case clean_status when 'in_progress' then 'Work in progress' when 'fixed' then 'Repair marked fixed' else 'Staff assigned' end;
  insert into public.issue_status_updates(issue_id, actor_id, old_status, new_status, note)
  values (target.id, auth.uid(), target.status,
    case clean_status when 'assigned' then 'assigned'::public.issue_status when 'in_progress' then 'in_progress'::public.issue_status else 'fixed'::public.issue_status end,
    coalesce(clean_note, status_label));

  insert into public.issue_comments(issue_id, author_id, body, is_official, comment_kind)
  values (target.id, auth.uid(), status_label || ' by ' || coalesce(caller.display_name, caller.username, 'verified staff') || case when clean_note is null then '' else ': ' || clean_note end, true, 'assignment');

  return result;
end;
$$;

revoke all on function public.assign_my_issue(uuid, text, text, text) from public;
grant execute on function public.assign_my_issue(uuid, text, text, text) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'staff_issue_assignments'
  ) then
    alter publication supabase_realtime add table public.staff_issue_assignments;
  end if;
end $$;
