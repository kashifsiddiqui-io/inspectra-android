-- Run once after the core migration. It lets approved members of the same
-- institute see the profile photo displayed beside a community message.
create policy "shared institute members read profile avatars"
on storage.objects for select to authenticated
using (
  bucket_id = 'evidence'
  and exists (
    select 1
    from public.profiles owner
    join public.institute_memberships theirs
      on theirs.user_id = owner.id and theirs.status = 'approved'
    join public.institute_memberships mine
      on mine.institute_id = theirs.institute_id
     and mine.user_id = auth.uid()
     and mine.status = 'approved'
    where owner.avatar_path = name
  )
);
