-- Community avatars: make the database reference and Storage object stay in sync.
-- Safe to run after 0004_community_profile_avatars.sql.

alter table public.communities
  add column if not exists avatar_path text;

-- Remove only dangling paths. No uploaded file or community message is deleted.
update public.communities c
set avatar_path = null
where c.avatar_path is not null
  and not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'evidence'
      and o.name = c.avatar_path
  );

create or replace function public.update_community_avatar(
  target_community uuid,
  new_avatar_path text
)
returns public.communities
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  result public.communities;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_community_member(target_community) then
    raise exception 'Approved community membership required';
  end if;

  -- The image must belong to the caller and the exact community being changed.
  if nullif(trim(new_avatar_path), '') is null
     or new_avatar_path not like auth.uid()::text || '/community/' || target_community::text || '/%' then
    raise exception 'Invalid community avatar path';
  end if;

  -- Never keep a database link to an absent Storage object.
  if not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'evidence'
      and o.name = new_avatar_path
  ) then
    raise exception 'Community image upload was not found. Upload it again.';
  end if;

  update public.communities
  set avatar_path = new_avatar_path
  where id = target_community
  returning * into result;

  insert into public.community_messages (community_id, author_id, body)
  values (target_community, auth.uid(), '[community-photo-updated]');

  return result;
end;
$$;

revoke all on function public.update_community_avatar(uuid, text) from public;
grant execute on function public.update_community_avatar(uuid, text) to authenticated;

-- Approved members may read only the avatar of their own community.
drop policy if exists "community members read community avatars" on storage.objects;
create policy "community members read community avatars"
on storage.objects for select to authenticated
using (
  bucket_id = 'evidence'
  and exists (
    select 1
    from public.communities c
    where c.avatar_path = storage.objects.name
      and public.is_community_member(c.id)
  )
);

-- The app uploads avatars to: <user-id>/community/<community-id>/<file-name>.
-- This policy documents and enforces the intended secure path.
drop policy if exists "community members upload community avatars" on storage.objects;
create policy "community members upload community avatars"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'evidence'
  and (storage.foldername(name))[1] = auth.uid()::text
  and (storage.foldername(name))[2] = 'community'
  and exists (
    select 1
    from public.community_memberships m
    where m.community_id::text = (storage.foldername(name))[3]
      and m.user_id = auth.uid()
      and m.status = 'approved'
  )
);

-- Members on another device receive the changed avatar immediately.
do $$
begin
  alter publication supabase_realtime add table public.communities;
exception
  when duplicate_object then null;
end;
$$;
