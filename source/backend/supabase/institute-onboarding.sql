-- Run once in Supabase SQL Editor after profile-customization.sql and username-safety.sql.
-- Stores the institution name and the campus coordinate chosen during account onboarding.

alter table public.profiles
  add column if not exists institute_name text check (char_length(institute_name) between 3 and 140),
  add column if not exists campus_latitude numeric(9,6),
  add column if not exists campus_longitude numeric(9,6);

create or replace function public.set_my_campus(
  new_institute_name text,
  new_campus_latitude numeric,
  new_campus_longitude numeric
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

  if new_campus_latitude is null or new_campus_longitude is null
     or new_campus_latitude not between -90 and 90
     or new_campus_longitude not between -180 and 180 then
    raise exception 'Choose your current campus location';
  end if;

  update public.profiles
  set institute_name = trim(new_institute_name),
      campus_latitude = round(new_campus_latitude, 6),
      campus_longitude = round(new_campus_longitude, 6)
  where id = auth.uid()
  returning * into result;

  return result;
end;
$$;

grant execute on function public.set_my_campus(text, numeric, numeric) to authenticated;
