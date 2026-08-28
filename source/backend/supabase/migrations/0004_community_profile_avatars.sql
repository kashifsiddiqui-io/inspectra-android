-- Run after 0003_shared_profile_avatars.sql.
-- Approved community members can set a shared circular community profile image.

alter table public.communities
  add column if not exists avatar_path text;

create or replace function public.update_community_avatar(target_community uuid, new_avatar_path text)
returns public.communities
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.communities;
  result public.communities;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into target from public.communities where id = target_community;
  if target.id is null then
    raise exception 'Community not found';
  end if;
  if not public.is_community_member(target_community) then
    raise exception 'Approved community membership required';
  end if;
  if nullif(trim(new_avatar_path), '') is null
     or new_avatar_path not like auth.uid()::text || '/community/%' then
    raise exception 'Invalid community image path';
  end if;

  update public.communities
  set avatar_path = new_avatar_path
  where id = target_community
  returning * into result;

  -- The UI recognises this message as a compact system event instead of a normal bubble.
  insert into public.community_messages(community_id, author_id, body)
  values (target_community, auth.uid(), '[community-photo-updated]');

  return result;
end;
$$;

grant execute on function public.update_community_avatar(uuid, text) to authenticated;

drop policy if exists "community members read community avatars" on storage.objects;
create policy "community members read community avatars"
on storage.objects for select to authenticated
using (
  bucket_id = 'evidence'
  and exists (
    select 1
    from public.communities c
    where c.avatar_path = name
      and public.is_community_member(c.id)
  )
);
