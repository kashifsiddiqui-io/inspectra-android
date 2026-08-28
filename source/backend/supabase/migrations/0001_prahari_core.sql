-- PRAHARI / Oculus — SIH26095 core backend
-- Run this file in Supabase SQL Editor or with `supabase db push`.
-- It intentionally stores no service-role key; browser clients use only the publishable key.

create extension if not exists pgcrypto;

create type public.app_role as enum ('beneficiary', 'guardian', 'staff', 'institute_admin', 'pmu', 'inspector', 'dosje_admin');
create type public.verification_status as enum ('pending', 'verified', 'suspended');
create type public.membership_status as enum ('pending', 'approved', 'rejected');
create type public.community_role as enum ('owner', 'moderator', 'member');
create type public.issue_priority as enum ('low', 'medium', 'high', 'urgent');
create type public.issue_status as enum ('reported', 'acknowledged', 'assigned', 'in_progress', 'fixed', 'resolved', 'reopened');
create type public.assignment_status as enum ('assigned', 'accepted', 'completed', 'cancelled');

create table public.institutes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  scheme_type text,
  address text,
  district text,
  state text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  compliance_score numeric(5,2) not null default 0 check (compliance_score between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique check (username ~ '^[a-z0-9_]{3,30}$'),
  display_name text,
  avatar_path text,
  role public.app_role not null default 'beneficiary',
  verification public.verification_status not null default 'pending',
  language text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.institute_memberships (
  institute_id uuid not null references public.institutes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null default 'beneficiary',
  status public.membership_status not null default 'pending',
  verified_at timestamptz,
  verified_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (institute_id, user_id)
);

create table public.communities (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  name text not null check (char_length(name) between 3 and 70),
  topic text not null check (char_length(topic) between 3 and 180),
  invite_code text unique not null default encode(gen_random_bytes(9), 'hex'),
  created_by uuid not null references public.profiles(id),
  is_official boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.community_memberships (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.community_role not null default 'member',
  status public.membership_status not null default 'pending',
  approved_at timestamptz,
  approved_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (community_id, user_id)
);

create table public.community_messages (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text check (char_length(body) <= 2000),
  attachment_path text,
  attachment_type text check (attachment_type in ('image', 'file', 'audio')),
  is_official boolean not null default false,
  created_at timestamptz not null default now(),
  check (nullif(trim(coalesce(body, '')), '') is not null or attachment_path is not null)
);

create table public.issues (
  id uuid primary key default gen_random_uuid(),
  public_ref text unique not null default ('PRH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  institute_id uuid not null references public.institutes(id),
  reporter_id uuid not null references public.profiles(id),
  title text not null check (char_length(title) between 5 and 180),
  description text not null check (char_length(description) between 5 and 2000),
  category text not null,
  priority public.issue_priority not null default 'medium',
  status public.issue_status not null default 'reported',
  location_detail text not null,
  latitude numeric(9,6),
  longitude numeric(9,6),
  media_paths text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.issue_comments (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete cascade,
  author_id uuid not null references public.profiles(id),
  body text not null check (char_length(body) between 1 and 2000),
  is_official boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.issue_confirmations (
  issue_id uuid not null references public.issues(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (issue_id, user_id)
);

create table public.issue_status_updates (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  old_status public.issue_status,
  new_status public.issue_status not null,
  note text,
  evidence_paths text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.inspection_assignments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id),
  issue_id uuid references public.issues(id) on delete set null,
  inspector_id uuid not null references public.profiles(id),
  assigned_by uuid references public.profiles(id),
  status public.assignment_status not null default 'assigned',
  scheduled_for timestamptz,
  selection_reason jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.inspection_reports (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.inspection_assignments(id) on delete cascade,
  inspector_id uuid not null references public.profiles(id),
  checklist jsonb not null default '{}'::jsonb,
  notes text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  evidence_paths text[] not null default '{}',
  submitted_at timestamptz not null default now()
);

create table public.anomaly_flags (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id),
  issue_id uuid references public.issues(id) on delete cascade,
  kind text not null,
  confidence numeric(5,2) check (confidence between 0 and 100),
  details jsonb not null default '{}'::jsonb,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index issues_institute_created_idx on public.issues(institute_id, created_at desc);
create index issues_institute_status_idx on public.issues(institute_id, status);
create index comments_issue_created_idx on public.issue_comments(issue_id, created_at);
create index messages_community_created_idx on public.community_messages(community_id, created_at);
create index assignments_inspector_status_idx on public.inspection_assignments(inspector_id, status);

create or replace function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
create trigger profiles_updated_at before update on public.profiles for each row execute procedure public.set_updated_at();
create trigger issues_updated_at before update on public.issues for each row execute procedure public.set_updated_at();

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, 'user'), '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

create or replace function public.is_platform_role(required_roles public.app_role[]) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = any(required_roles) and p.verification = 'verified');
$$;

create or replace function public.is_institute_member(target_institute uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.institute_memberships m join public.profiles p on p.id = m.user_id
    where m.institute_id = target_institute and m.user_id = auth.uid() and m.status = 'approved' and p.verification = 'verified'
  );
$$;

create or replace function public.is_community_member(target_community uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.community_memberships where community_id = target_community and user_id = auth.uid() and status = 'approved');
$$;

create or replace function public.log_audit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), lower(tg_op), tg_table_name, coalesce(new.id, old.id), jsonb_build_object('at', now()));
  return coalesce(new, old);
end;
$$;
create trigger issues_audit after insert or update or delete on public.issues for each row execute procedure public.log_audit();
create trigger assignments_audit after insert or update or delete on public.inspection_assignments for each row execute procedure public.log_audit();
create trigger reports_audit after insert or update or delete on public.inspection_reports for each row execute procedure public.log_audit();

-- Direct profile edits cannot grant roles or alter verification. Use the safe RPC below.
create or replace function public.update_my_profile(new_username text, new_display_name text, new_avatar_path text, new_language text default 'en')
returns public.profiles language plpgsql security definer set search_path = public as $$
declare result public.profiles;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.profiles set username = lower(new_username), display_name = new_display_name, avatar_path = new_avatar_path, language = new_language where id = auth.uid() returning * into result;
  return result;
end; $$;

create or replace function public.request_institute_access(target_institute uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.institute_memberships(institute_id, user_id) values (target_institute, auth.uid()) on conflict (institute_id, user_id) do nothing;
end; $$;

create or replace function public.create_community(target_institute uuid, community_name text, community_topic text)
returns public.communities language plpgsql security definer set search_path = public as $$
declare created public.communities;
begin
  if not public.is_institute_member(target_institute) then raise exception 'Verified institute membership required'; end if;
  insert into public.communities(institute_id, name, topic, created_by) values (target_institute, trim(community_name), trim(community_topic), auth.uid()) returning * into created;
  insert into public.community_memberships(community_id, user_id, role, status, approved_at, approved_by) values (created.id, auth.uid(), 'owner', 'approved', now(), auth.uid());
  return created;
end; $$;

create or replace function public.request_community_join(code text)
returns public.membership_status language plpgsql security definer set search_path = public as $$
declare target public.communities; current_status public.membership_status;
begin
  select * into target from public.communities where invite_code = code;
  if target.id is null then raise exception 'Invalid invite link'; end if;
  if not public.is_institute_member(target.institute_id) then raise exception 'Verified institute membership required'; end if;
  insert into public.community_memberships(community_id, user_id) values (target.id, auth.uid()) on conflict (community_id, user_id) do nothing;
  select status into current_status from public.community_memberships where community_id = target.id and user_id = auth.uid();
  return current_status;
end; $$;

create or replace function public.set_issue_status(target_issue uuid, next_status public.issue_status, note text default null, proof_paths text[] default '{}')
returns public.issues language plpgsql security definer set search_path = public as $$
declare current_issue public.issues; result public.issues; caller_role public.app_role;
begin
  select * into current_issue from public.issues where id = target_issue;
  if current_issue.id is null then raise exception 'Issue not found'; end if;
  select role into caller_role from public.profiles where id = auth.uid();
  if not public.is_institute_member(current_issue.institute_id) then raise exception 'Institute access required'; end if;
  if next_status in ('acknowledged', 'assigned', 'in_progress', 'fixed') and caller_role not in ('staff', 'institute_admin', 'pmu', 'inspector', 'dosje_admin') then raise exception 'Staff role required'; end if;
  if next_status in ('resolved', 'reopened') and caller_role not in ('inspector', 'pmu', 'dosje_admin') then raise exception 'Independent verification role required'; end if;
  update public.issues set status = next_status, resolved_at = case when next_status = 'resolved' then now() else null end where id = target_issue returning * into result;
  insert into public.issue_status_updates(issue_id, actor_id, old_status, new_status, note, evidence_paths) values (target_issue, auth.uid(), current_issue.status, next_status, note, proof_paths);
  return result;
end; $$;

create or replace function public.assign_next_inspector(target_institute uuid, target_issue uuid default null)
returns public.inspection_assignments language plpgsql security definer set search_path = public as $$
declare chosen uuid; created public.inspection_assignments;
begin
  if not public.is_platform_role(array['pmu'::public.app_role, 'dosje_admin'::public.app_role]) then raise exception 'PMU role required'; end if;
  select p.id into chosen from public.profiles p
  where p.role = 'inspector' and p.verification = 'verified'
    and not exists (select 1 from public.institute_memberships m where m.user_id = p.id and m.institute_id = target_institute)
    and not exists (select 1 from public.inspection_assignments a where a.inspector_id = p.id and a.institute_id = target_institute and a.created_at > now() - interval '30 days')
  order by md5(p.id::text || current_date::text) limit 1;
  if chosen is null then raise exception 'No conflict-free inspector is available'; end if;
  insert into public.inspection_assignments(institute_id, issue_id, inspector_id, assigned_by, selection_reason)
  values (target_institute, target_issue, chosen, auth.uid(), jsonb_build_object('method', 'daily deterministic rotation', 'excluded_recent_days', 30, 'conflict_check', true)) returning * into created;
  return created;
end; $$;

alter table public.institutes enable row level security;
alter table public.profiles enable row level security;
alter table public.institute_memberships enable row level security;
alter table public.communities enable row level security;
alter table public.community_memberships enable row level security;
alter table public.community_messages enable row level security;
alter table public.issues enable row level security;
alter table public.issue_comments enable row level security;
alter table public.issue_confirmations enable row level security;
alter table public.issue_status_updates enable row level security;
alter table public.inspection_assignments enable row level security;
alter table public.inspection_reports enable row level security;
alter table public.anomaly_flags enable row level security;
alter table public.audit_log enable row level security;

create policy "approved members see institute" on public.institutes for select using (public.is_institute_member(id) or public.is_platform_role(array['pmu'::public.app_role, 'inspector'::public.app_role, 'dosje_admin'::public.app_role]));
create policy "profile owner reads profile" on public.profiles for select using (id = auth.uid());
create policy "linked members see minimal profiles" on public.profiles for select using (exists (select 1 from public.institute_memberships mine join public.institute_memberships theirs on theirs.institute_id = mine.institute_id where mine.user_id = auth.uid() and mine.status = 'approved' and theirs.user_id = profiles.id and theirs.status = 'approved'));
create policy "membership self reads" on public.institute_memberships for select using (user_id = auth.uid() or public.is_platform_role(array['institute_admin'::public.app_role, 'pmu'::public.app_role, 'dosje_admin'::public.app_role]));
create policy "members see communities" on public.communities for select using (public.is_institute_member(institute_id));
create policy "community members read membership" on public.community_memberships for select using (user_id = auth.uid() or public.is_community_member(community_id));
create policy "community members read messages" on public.community_messages for select using (public.is_community_member(community_id));
create policy "community members send messages" on public.community_messages for insert with check (author_id = auth.uid() and public.is_community_member(community_id));
create policy "members see institute issues" on public.issues for select using (public.is_institute_member(institute_id) or public.is_platform_role(array['pmu'::public.app_role, 'inspector'::public.app_role, 'dosje_admin'::public.app_role]));
create policy "members report issue" on public.issues for insert with check (reporter_id = auth.uid() and public.is_institute_member(institute_id));
create policy "members read issue comments" on public.issue_comments for select using (exists (select 1 from public.issues i where i.id = issue_id and public.is_institute_member(i.institute_id)));
create policy "members comment" on public.issue_comments for insert with check (author_id = auth.uid() and exists (select 1 from public.issues i where i.id = issue_id and public.is_institute_member(i.institute_id)));
create policy "members read confirmations" on public.issue_confirmations for select using (exists (select 1 from public.issues i where i.id = issue_id and public.is_institute_member(i.institute_id)));
create policy "member manages own confirmation" on public.issue_confirmations for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "members read status updates" on public.issue_status_updates for select using (exists (select 1 from public.issues i where i.id = issue_id and public.is_institute_member(i.institute_id)));
create policy "assigned inspector sees assignments" on public.inspection_assignments for select using (inspector_id = auth.uid() or public.is_platform_role(array['pmu'::public.app_role, 'dosje_admin'::public.app_role]));
create policy "assigned inspector writes report" on public.inspection_reports for insert with check (inspector_id = auth.uid() and exists (select 1 from public.inspection_assignments a where a.id = assignment_id and a.inspector_id = auth.uid()));
create policy "assigned inspector sees reports" on public.inspection_reports for select using (inspector_id = auth.uid() or public.is_platform_role(array['pmu'::public.app_role, 'dosje_admin'::public.app_role]));
create policy "platform sees flags" on public.anomaly_flags for select using (public.is_platform_role(array['pmu'::public.app_role, 'inspector'::public.app_role, 'dosje_admin'::public.app_role]));
create policy "platform sees audit" on public.audit_log for select using (public.is_platform_role(array['pmu'::public.app_role, 'dosje_admin'::public.app_role]));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 26214400, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'audio/mpeg'])
on conflict (id) do nothing;

create policy "verified members upload own evidence" on storage.objects for insert to authenticated with check (
  bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text
  and exists (select 1 from public.profiles where id = auth.uid() and verification = 'verified')
);
create policy "members read evidence in their institute scope" on storage.objects for select to authenticated using (
  bucket_id = 'evidence' and (
    exists (select 1 from public.issues i where name = any(i.media_paths) and public.is_institute_member(i.institute_id))
    or exists (select 1 from public.issue_status_updates u join public.issues i on i.id = u.issue_id where name = any(u.evidence_paths) and public.is_institute_member(i.institute_id))
    or exists (select 1 from public.community_messages m where m.attachment_path = name and public.is_community_member(m.community_id))
    or exists (select 1 from public.profiles p where p.avatar_path = name and p.id = auth.uid())
  )
);

alter publication supabase_realtime add table public.issues, public.issue_comments, public.issue_status_updates, public.community_messages;
