-- Fix a column-name collision in the community avatar Storage policy.
-- `communities` also has a `name` column, so the outer Storage object name
-- must be fully qualified or every signed URL is incorrectly denied.

drop policy if exists "community members read community avatars" on storage.objects;

create policy "community members read community avatars"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'evidence'
  and exists (
    select 1
    from public.communities c
    where c.avatar_path = storage.objects.name
      and public.is_community_member(c.id)
  )
);
