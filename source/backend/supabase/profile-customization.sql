-- Run once in Supabase SQL Editor after 0001_prahari_core.sql.
-- Adds public-safe profile fields: username, bio and circular avatar path.

alter table public.profiles
add column if not exists bio text check (char_length(bio) <= 160);

alter table public.profiles
add column if not exists pronouns text check (char_length(pronouns) <= 40),
add column if not exists link_url text check (char_length(link_url) <= 240),
add column if not exists banner_text text check (char_length(banner_text) <= 80),
add column if not exists gender text check (char_length(gender) <= 30);

drop function if exists public.update_my_profile(text, text, text, text, text);

create function public.update_my_profile(
  new_username text,
  new_display_name text,
  new_avatar_path text,
  new_bio text,
  new_pronouns text default null,
  new_link_url text default null,
  new_banner_text text default null,
  new_gender text default null,
  new_language text default 'en'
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

  if lower(trim(new_username)) !~ '^[a-z0-9_]{3,30}$' then
    raise exception 'Username must use 3-30 lowercase letters, numbers or underscores';
  end if;

  update public.profiles
  set username = lower(trim(new_username)),
      display_name = nullif(trim(new_display_name), ''),
      avatar_path = new_avatar_path,
      bio = nullif(trim(new_bio), ''),
      pronouns = nullif(trim(new_pronouns), ''),
      link_url = nullif(trim(new_link_url), ''),
      banner_text = nullif(trim(new_banner_text), ''),
      gender = nullif(trim(new_gender), ''),
      language = new_language
  where id = auth.uid()
  returning * into result;

  return result;
end;
$$;

-- Approved members can view another approved member's avatar in the same institute.
drop policy if exists "members read profile avatars" on storage.objects;

create policy "members read profile avatars"
on storage.objects for select to authenticated
using (
  bucket_id = 'evidence'
  and exists (
    select 1
    from public.profiles owner
    join public.institute_memberships owner_membership
      on owner_membership.user_id = owner.id
    join public.institute_memberships viewer_membership
      on viewer_membership.institute_id = owner_membership.institute_id
    where owner.avatar_path = name
      and viewer_membership.user_id = auth.uid()
      and viewer_membership.status = 'approved'
      and owner_membership.status = 'approved'
  )
);
