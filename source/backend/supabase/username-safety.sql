-- Run once in the Supabase SQL Editor.
-- This is the authoritative username check. The app UI mirrors it for a quick response,
-- but this database function prevents bypassing it from another device or direct API call.

create or replace function public.validate_oculus_username(candidate text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized text := lower(trim(coalesce(candidate, '')));
  folded text;
begin
  if normalized !~ '^[a-z0-9_]{3,30}$' then
    raise exception 'USERNAME_INVALID';
  end if;

  -- Also catches basic leetspeak variants such as sh1t or p0rn.
  folded := replace(replace(replace(replace(replace(normalized, '0', 'o'), '1', 'i'), '3', 'e'), '4', 'a'), '5', 's');

  if folded ~ '(fuck|shit|bitch|cunt|dick|pussy|porn|nude|rape|terror|bomb|suicide)' then
    raise exception 'USERNAME_NOT_APPROPRIATE';
  end if;

  if normalized ~ '^(admin|administrator|support|oculus|system|moderator|staff|official)$' then
    raise exception 'USERNAME_NOT_APPROPRIATE';
  end if;

  if exists (
    select 1
    from public.profiles profile
    where profile.id <> auth.uid()
      and profile.username = normalized
  ) then
    raise exception 'USERNAME_TAKEN';
  end if;
end;
$$;

-- Remove the older overloads so the mobile app always reaches this secured version.
drop function if exists public.update_my_profile(text, text, text, text);
drop function if exists public.update_my_profile(text, text, text, text, text, text, text, text, text);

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

  perform public.validate_oculus_username(new_username);

  begin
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
  exception when unique_violation then
    -- Covers two users submitting the same name at almost the same moment.
    raise exception 'USERNAME_TAKEN';
  end;

  return result;
end;
$$;

revoke all on function public.validate_oculus_username(text) from public;
grant execute on function public.update_my_profile(text, text, text, text, text, text, text, text, text) to authenticated;
