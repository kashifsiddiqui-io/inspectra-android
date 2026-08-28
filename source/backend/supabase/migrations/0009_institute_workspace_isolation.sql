-- One private workspace per institute.
-- Run after 0007_profile_campus_map.sql and 0008_reporting_location_and_ai.sql.
-- Users entering the same official institute name (case and extra spaces ignored)
-- share that institute's reports and communities. Other institutes stay isolated.

create or replace function public.normalize_institute_name(value text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(lower(btrim(coalesce(value, ''))), '\s+', ' ', 'g');
$$;

create or replace function public.resolve_institute_workspace(
  requested_name text,
  requested_address text default null,
  requested_latitude numeric default null,
  requested_longitude numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_name text := public.normalize_institute_name(requested_name);
  workspace_id uuid;
begin
  if char_length(normalized_name) not between 3 and 140 then
    raise exception 'Enter a valid institute name';
  end if;

  -- Prevent duplicate workspaces when several students complete onboarding together.
  perform pg_advisory_xact_lock(hashtextextended(normalized_name, 0));

  select id into workspace_id
  from public.institutes
  where public.normalize_institute_name(name) = normalized_name
  order by created_at asc
  limit 1;

  if workspace_id is null then
    insert into public.institutes(name, address, latitude, longitude)
    values (
      btrim(requested_name),
      nullif(btrim(coalesce(requested_address, '')), ''),
      requested_latitude,
      requested_longitude
    )
    returning id into workspace_id;
  else
    update public.institutes
    set address = coalesce(address, nullif(btrim(coalesce(requested_address, '')), '')),
        latitude = coalesce(latitude, requested_latitude),
        longitude = coalesce(longitude, requested_longitude)
    where id = workspace_id;
  end if;

  return workspace_id;
end;
$$;

-- Replaces the campus-save RPC. It now saves the campus and joins exactly one
-- active beneficiary workspace for the signed-in user.
create or replace function public.set_my_campus(
  new_institute_name text,
  new_campus_latitude numeric,
  new_campus_longitude numeric,
  new_campus_name text default null,
  new_campus_address text default null,
  new_campus_place_id text default null,
  new_location_visibility text default 'public'
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.profiles;
  target_institute uuid;
  current_verification public.verification_status;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select verification into current_verification
  from public.profiles
  where id = auth.uid();
  if current_verification is distinct from 'verified'::public.verification_status then
    raise exception 'Verified Google authentication is required';
  end if;

  if char_length(public.normalize_institute_name(new_institute_name)) not between 3 and 140 then
    raise exception 'Enter your institute name';
  end if;
  if (new_campus_latitude is null) <> (new_campus_longitude is null) then
    raise exception 'Choose both parts of the campus location';
  end if;
  if new_campus_latitude is not null and (
    new_campus_latitude not between -90 and 90
    or new_campus_longitude not between -180 and 180
  ) then
    raise exception 'Choose a valid campus location';
  end if;
  if coalesce(new_location_visibility, 'public') not in ('public', 'connections', 'hidden') then
    raise exception 'Choose a valid location visibility';
  end if;

  target_institute := public.resolve_institute_workspace(
    new_institute_name,
    new_campus_address,
    new_campus_latitude,
    new_campus_longitude
  );

  insert into public.institute_memberships(institute_id, user_id, role, status, verified_at)
  values (target_institute, auth.uid(), 'beneficiary', 'approved', now())
  on conflict (institute_id, user_id) do update
    set status = 'approved',
        verified_at = coalesce(institute_memberships.verified_at, excluded.verified_at);

  -- A normal beneficiary account belongs to one active institute workspace.
  -- Platform and staff memberships are deliberately preserved.
  delete from public.institute_memberships
  where user_id = auth.uid()
    and institute_id <> target_institute
    and role in ('beneficiary', 'guardian');

  update public.profiles
  set institute_name = btrim(new_institute_name),
      campus_latitude = case when new_campus_latitude is null then null else round(new_campus_latitude, 6) end,
      campus_longitude = case when new_campus_longitude is null then null else round(new_campus_longitude, 6) end,
      campus_name = nullif(btrim(coalesce(new_campus_name, '')), ''),
      campus_address = nullif(btrim(coalesce(new_campus_address, '')), ''),
      campus_place_id = nullif(btrim(coalesce(new_campus_place_id, '')), ''),
      location_visibility = coalesce(new_location_visibility, 'public')
  where id = auth.uid()
  returning * into result;

  return result;
end;
$$;

-- Browser clients use this to choose the one institute ID for all reads,
-- writes and real-time subscriptions. Exact coordinates are never returned.
create or replace function public.get_my_institute()
returns table (
  id uuid,
  name text,
  address text
)
language sql
stable
security definer
set search_path = public
as $$
  select i.id, i.name, i.address
  from public.institute_memberships m
  join public.institutes i on i.id = m.institute_id
  join public.profiles p on p.id = m.user_id
  where m.user_id = auth.uid()
    and m.status = 'approved'
    and p.verification = 'verified'
    and m.role in ('beneficiary', 'guardian')
  order by m.verified_at desc nulls last, m.created_at desc
  limit 1;
$$;

-- Community membership also requires membership of the community's institute.
-- This closes access to an old invite if the user later moves to another workspace.
create or replace function public.is_community_member(target_community uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.community_memberships cm
    join public.communities c on c.id = cm.community_id
    where cm.community_id = target_community
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
      and public.is_institute_member(c.institute_id)
  );
$$;

-- Safely move existing verified demo users into the workspace represented by
-- their saved institute name. Existing issues and creator-owned communities
-- follow their owner, so previous demo records do not remain cross-campus.
do $$
declare
  member_record record;
  target_institute uuid;
begin
  for member_record in
    select p.id, p.institute_name, p.campus_address, p.campus_latitude, p.campus_longitude
    from public.profiles p
    where p.verification = 'verified'
      and char_length(public.normalize_institute_name(p.institute_name)) between 3 and 140
  loop
    target_institute := public.resolve_institute_workspace(
      member_record.institute_name,
      member_record.campus_address,
      member_record.campus_latitude,
      member_record.campus_longitude
    );

    insert into public.institute_memberships(institute_id, user_id, role, status, verified_at)
    values (target_institute, member_record.id, 'beneficiary', 'approved', now())
    on conflict (institute_id, user_id) do update
      set status = 'approved',
          verified_at = coalesce(institute_memberships.verified_at, excluded.verified_at);

    delete from public.institute_memberships
    where user_id = member_record.id
      and institute_id <> target_institute
      and role in ('beneficiary', 'guardian');
  end loop;
end;
$$;

update public.issues issue
set institute_id = member.institute_id
from public.institute_memberships member
where member.user_id = issue.reporter_id
  and member.status = 'approved'
  and member.role in ('beneficiary', 'guardian')
  and member.institute_id <> issue.institute_id;

update public.communities community
set institute_id = member.institute_id
from public.institute_memberships member
where member.user_id = community.created_by
  and member.status = 'approved'
  and member.role in ('beneficiary', 'guardian')
  and member.institute_id <> community.institute_id;

revoke all on function public.resolve_institute_workspace(text, text, numeric, numeric) from public;
grant execute on function public.set_my_campus(text, numeric, numeric, text, text, text, text) to authenticated;
grant execute on function public.get_my_institute() to authenticated;
