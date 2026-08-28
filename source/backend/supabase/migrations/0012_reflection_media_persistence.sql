-- Inspectra: durable reflection media.
-- Safe to run after the existing migrations. It is idempotent and keeps all
-- evidence private to verified members of the reporting institute.

alter table public.issue_comments
  add column if not exists media_paths text[] not null default '{}';

alter table public.issue_comments
  drop constraint if exists issue_comments_media_paths_limit;

alter table public.issue_comments
  add constraint issue_comments_media_paths_limit
  check (cardinality(media_paths) <= 4) not valid;

create or replace function public.add_issue_reflection(
  target_issue uuid,
  reflection_body text,
  reflection_media_paths text[] default '{}'
)
returns public.issue_comments
language plpgsql
security definer
set search_path = public
as $$
declare
  current_issue public.issues;
  created_reflection public.issue_comments;
  clean_body text := nullif(btrim(coalesce(reflection_body, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into current_issue
  from public.issues
  where id = target_issue;

  if current_issue.id is null then
    raise exception 'Issue not found';
  end if;
  if not public.is_institute_member(current_issue.institute_id) then
    raise exception 'Institute access required';
  end if;
  if clean_body is null and cardinality(coalesce(reflection_media_paths, '{}')) = 0 then
    raise exception 'Write an update or attach an image';
  end if;
  if char_length(coalesce(clean_body, '')) > 2000 then
    raise exception 'Reflection is too long';
  end if;
  if cardinality(coalesce(reflection_media_paths, '{}')) > 4 then
    raise exception 'Upload at most four images';
  end if;
  if exists (
    select 1
    from unnest(coalesce(reflection_media_paths, '{}')) as media_path
    where media_path not like auth.uid()::text || '/reflections/%'
       or not exists (
         select 1
         from storage.objects object
         where object.bucket_id = 'evidence'
           and object.name = media_path
       )
  ) then
    raise exception 'Invalid reflection image';
  end if;

  insert into public.issue_comments (
    issue_id, author_id, body, is_official, comment_kind, media_paths
  ) values (
    target_issue,
    auth.uid(),
    coalesce(clean_body, 'Shared a photo update'),
    false,
    'reflection',
    coalesce(reflection_media_paths, '{}')
  ) returning * into created_reflection;

  return created_reflection;
end;
$$;

drop policy if exists "members read reflection evidence" on storage.objects;
create policy "members read reflection evidence"
on storage.objects for select to authenticated
using (
  bucket_id = 'evidence'
  and exists (
    select 1
    from public.issue_comments reflection
    join public.issues issue on issue.id = reflection.issue_id
    where storage.objects.name = any(reflection.media_paths)
      and public.is_institute_member(issue.institute_id)
  )
);

revoke all on function public.add_issue_reflection(uuid, text, text[]) from public;
grant execute on function public.add_issue_reflection(uuid, text, text[]) to authenticated;
