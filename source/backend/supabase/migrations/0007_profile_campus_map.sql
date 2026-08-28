-- Clarus campus setup: readable public location, private precise coordinates.
-- Run this after institute-onboarding.sql and username-safety.sql.

alter table public.profiles
  add column if not exists campus_name text check (char_length(campus_name) <= 160),
  add column if not exists campus_address text check (char_length(campus_address) <= 280),
  add column if not exists campus_place_id text check (char_length(campus_place_id) <= 120),
  add column if not exists location_visibility text not null default 'public'
    check (location_visibility in ('public', 'connections', 'hidden'));

-- The old three-argument function remains available for older app builds.
-- The mobile app uses this extended signature to persist the selected map label.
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
declare result public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if char_length(trim(coalesce(new_institute_name, ''))) not between 3 and 140 then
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

  update public.profiles
  set institute_name = trim(new_institute_name),
      campus_latitude = case when new_campus_latitude is null then null else round(new_campus_latitude, 6) end,
      campus_longitude = case when new_campus_longitude is null then null else round(new_campus_longitude, 6) end,
      campus_name = nullif(trim(coalesce(new_campus_name, '')), ''),
      campus_address = nullif(trim(coalesce(new_campus_address, '')), ''),
      campus_place_id = nullif(trim(coalesce(new_campus_place_id, '')), ''),
      location_visibility = coalesce(new_location_visibility, 'public')
  where id = auth.uid()
  returning * into result;

  return result;
end;
$$;

grant execute on function public.set_my_campus(text, numeric, numeric, text, text, text, text) to authenticated;

-- Safe projection for shareable profiles. Coordinates are intentionally absent.
create or replace function public.get_public_profile(target_username text)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_path text,
  bio text,
  pronouns text,
  link_url text,
  banner_text text,
  gender text,
  institute_name text,
  campus_name text,
  campus_address text,
  location_visibility text,
  role public.app_role,
  verification public.verification_status
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.username, p.display_name, p.avatar_path, p.bio, p.pronouns,
         p.link_url, p.banner_text, p.gender, p.institute_name,
         case when p.location_visibility = 'public' then p.campus_name else null end,
         case when p.location_visibility = 'public' then p.campus_address else null end,
         p.location_visibility, p.role, p.verification
  from public.profiles p
  where p.username = lower(trim(target_username))
    and p.verification = 'verified'
  limit 1;
$$;

grant execute on function public.get_public_profile(text) to authenticated;
