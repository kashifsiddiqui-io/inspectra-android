-- Clarus identity verification: student UIN markers and institute staff codes.
-- Run after 0010_issue_reflections_and_live_cycle.sql.

create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists student_uin text,
  add column if not exists department_name text,
  add column if not exists identity_verified_at timestamptz,
  add column if not exists staff_verified_at timestamptz;

create unique index if not exists profiles_student_uin_unique
  on public.profiles (lower(student_uin)) where student_uin is not null;

create table if not exists public.institute_identity_rules (
  institute_id uuid primary key references public.institutes(id) on delete cascade,
  student_uin_marker text not null check (char_length(student_uin_marker) between 2 and 16),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.staff_access_codes (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  code_hash text not null,
  label text not null default 'Staff access',
  max_uses integer not null default 1 check (max_uses > 0),
  uses_count integer not null default 0 check (uses_count >= 0),
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.staff_code_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.staff_access_codes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  unique (code_id, user_id)
);

alter table public.staff_access_codes enable row level security;
alter table public.staff_code_redemptions enable row level security;

create or replace function public.complete_identity_verification(
  new_institute_name text,
  new_department_name text,
  new_student_uin text default null,
  new_staff_access_code text default null
)
returns public.profiles
language plpgsql security definer set search_path = public
as $$
declare
  target_institute uuid;
  rule_record public.institute_identity_rules;
  code_record public.staff_access_codes;
  result public.profiles;
  clean_uin text := nullif(upper(btrim(coalesce(new_student_uin, ''))), '');
  clean_department text := nullif(btrim(coalesce(new_department_name, '')), '');
  clean_staff_code text := nullif(upper(btrim(coalesce(new_staff_access_code, ''))), '');
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if clean_department is null or char_length(clean_department) > 100 then raise exception 'DEPARTMENT_INVALID'; end if;

  select m.institute_id into target_institute
  from public.institute_memberships m join public.institutes i on i.id = m.institute_id
  where m.user_id = auth.uid() and m.status = 'approved'
    and public.normalize_institute_name(i.name) = public.normalize_institute_name(new_institute_name)
  limit 1;
  if target_institute is null then raise exception 'VERIFICATION_INFORMATION_MISMATCH'; end if;

  if clean_staff_code is not null then
    select * into code_record from public.staff_access_codes
    where institute_id = target_institute and active = true
      and (expires_at is null or expires_at > now()) and uses_count < max_uses
      and code_hash = encode(digest(lower(clean_staff_code), 'sha256'), 'hex')
    for update;
    if code_record.id is null then raise exception 'STAFF_CODE_INVALID'; end if;
    insert into public.staff_code_redemptions(code_id, user_id) values (code_record.id, auth.uid());
    update public.staff_access_codes set uses_count = uses_count + 1 where id = code_record.id;
    insert into public.institute_memberships(institute_id, user_id, role, status, verified_at)
    values (target_institute, auth.uid(), 'staff', 'approved', now())
    on conflict (institute_id, user_id) do update set role = 'staff', status = 'approved', verified_at = coalesce(institute_memberships.verified_at, now());
    update public.profiles set department_name = clean_department, role = 'staff', staff_verified_at = now(), identity_verified_at = now()
    where id = auth.uid() returning * into result;
    return result;
  end if;

  if clean_uin is null or clean_uin !~ '^[A-Z0-9-]{6,40}$' then raise exception 'STUDENT_UIN_INVALID'; end if;
  select * into rule_record from public.institute_identity_rules where institute_id = target_institute and is_active = true;
  if rule_record.institute_id is null or position(upper(rule_record.student_uin_marker) in clean_uin) = 0 then
    raise exception 'VERIFICATION_INFORMATION_MISMATCH';
  end if;
  update public.profiles set student_uin = clean_uin, department_name = clean_department, identity_verified_at = now()
  where id = auth.uid() returning * into result;
  return result;
end;
$$;

grant execute on function public.complete_identity_verification(text, text, text, text) to authenticated;

-- Include staff in normal workspace reads after verified code redemption.
create or replace function public.get_my_institute()
returns table (id uuid, name text, address text)
language sql stable security definer set search_path = public
as $$
  select i.id, i.name, i.address
  from public.institute_memberships m join public.institutes i on i.id = m.institute_id join public.profiles p on p.id = m.user_id
  where m.user_id = auth.uid() and m.status = 'approved' and p.verification = 'verified'
    and m.role in ('beneficiary', 'guardian', 'staff', 'institute_admin')
  order by m.verified_at desc nulls last, m.created_at desc limit 1;
$$;

-- Public profile fields explicitly requested for the hackathon demo.
drop function if exists public.get_public_profile(text);
create function public.get_public_profile(target_username text)
returns table (id uuid, username text, display_name text, avatar_path text, bio text, pronouns text, link_url text, banner_text text, gender text, institute_name text, student_uin text, department_name text, campus_name text, campus_address text, location_visibility text, role public.app_role, verification public.verification_status, staff_verified_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, p.display_name, p.avatar_path, p.bio, p.pronouns, p.link_url, p.banner_text, p.gender,
         p.institute_name, p.student_uin, p.department_name,
         case when p.location_visibility = 'public' then p.campus_name else null end,
         case when p.location_visibility = 'public' then p.campus_address else null end,
         p.location_visibility, p.role, p.verification, p.staff_verified_at
  from public.profiles p where p.username = lower(trim(target_username)) and p.verification = 'verified' limit 1;
$$;
grant execute on function public.get_public_profile(text) to authenticated;

-- KBN student rule. Run after the KBN workspace has been created.
insert into public.institute_identity_rules (institute_id, student_uin_marker)
select id, 'KB02' from public.institutes
where public.normalize_institute_name(name) = public.normalize_institute_name('Khaja Bandanawaz University')
on conflict (institute_id) do update set student_uin_marker = excluded.student_uin_marker, is_active = true;

-- Create a real code only in Supabase SQL Editor. Replace the placeholder.
-- The plaintext code is hashed and is never exposed by the frontend.
-- insert into public.staff_access_codes (institute_id, code_hash, label, max_uses, expires_at)
-- select id, encode(digest(lower('REPLACE_WITH_STAFF_CODE'), 'sha256'), 'hex'), 'KBN staff onboarding', 10, now() + interval '30 days'
-- from public.institutes where public.normalize_institute_name(name) = public.normalize_institute_name('Khaja Bandanawaz University');
