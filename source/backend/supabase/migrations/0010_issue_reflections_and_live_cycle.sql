-- Clarus issue reflections and 24-hour Live lifecycle.
-- Run after 0009_institute_workspace_isolation.sql.

alter table public.issues
  add column if not exists live_until timestamptz not null default (now() + interval '24 hours'),
  add column if not exists last_reposted_at timestamptz,
  add column if not exists repost_count integer not null default 0 check (repost_count >= 0),
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles(id) on delete set null;

alter table public.issue_comments
  add column if not exists comment_kind text not null default 'reflection',
  add column if not exists media_paths text[] not null default '{}';

alter table public.issue_comments
  drop constraint if exists issue_comments_comment_kind_check;

alter table public.issue_comments
  add constraint issue_comments_comment_kind_check
  check (comment_kind in ('reflection', 'repost', 'work_done', 'verification'));

create index if not exists issues_institute_live_until_idx
  on public.issues (institute_id, live_until desc)
  where status <> 'resolved';

create index if not exists issue_comments_issue_kind_created_idx
  on public.issue_comments (issue_id, comment_kind, created_at desc);

-- Supports the Profile > Reflections gallery without scanning every comment.
create index if not exists issue_comments_author_created_idx
  on public.issue_comments (author_id, created_at desc);

-- Members may add only ordinary reflections directly. Repost, work-done and
-- verification records are emitted exclusively by the guarded RPCs below.
drop policy if exists "members comment" on public.issue_comments;
drop policy if exists "members add ordinary reflections" on public.issue_comments;
create policy "members add ordinary reflections"
on public.issue_comments for insert to authenticated
with check (
  author_id = auth.uid()
  and comment_kind = 'reflection'
  and is_official = false
  and exists (
    select 1 from public.issues issue
    where issue.id = issue_id
      and public.is_institute_member(issue.institute_id)
  )
  and not exists (
    select 1 from unnest(coalesce(media_paths, '{}')) as media_path
    where media_path not like auth.uid()::text || '/reflections/%'
  )
);

drop policy if exists "platform reads issue reflections" on public.issue_comments;
create policy "platform reads issue reflections"
on public.issue_comments for select to authenticated
using (public.is_platform_role(array['pmu'::public.app_role, 'inspector'::public.app_role, 'dosje_admin'::public.app_role]));

drop policy if exists "platform reads issue status updates" on public.issue_status_updates;
create policy "platform reads issue status updates"
on public.issue_status_updates for select to authenticated
using (public.is_platform_role(array['pmu'::public.app_role, 'inspector'::public.app_role, 'dosje_admin'::public.app_role]));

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
  created public.issue_comments;
  clean_body text := nullif(btrim(coalesce(reflection_body, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into current_issue from public.issues where id = target_issue;
  if current_issue.id is null then
    raise exception 'Issue not found';
  end if;
  if not public.is_institute_member(current_issue.institute_id) then
    raise exception 'Institute access required';
  end if;
  if clean_body is null and coalesce(array_length(reflection_media_paths, 1), 0) = 0 then
    raise exception 'Write an update or attach an image';
  end if;
  if char_length(coalesce(clean_body, '')) > 2000 then
    raise exception 'Reflection is too long';
  end if;
  if coalesce(array_length(reflection_media_paths, 1), 0) > 4 then
    raise exception 'Upload at most four images';
  end if;
  if exists (
    select 1
    from unnest(coalesce(reflection_media_paths, '{}')) as media_path
    where media_path not like auth.uid()::text || '/reflections/%'
       or not exists (
         select 1 from storage.objects object
         where object.bucket_id = 'evidence' and object.name = media_path
       )
  ) then
    raise exception 'Invalid reflection image';
  end if;

  insert into public.issue_comments(issue_id, author_id, body, comment_kind, media_paths)
  values (
    target_issue,
    auth.uid(),
    coalesce(clean_body, 'Shared a photo update'),
    'reflection',
    coalesce(reflection_media_paths, '{}')
  )
  returning * into created;

  return created;
end;
$$;

create or replace function public.repost_issue(target_issue uuid)
returns public.issues
language plpgsql
security definer
set search_path = public
as $$
declare
  current_issue public.issues;
  updated_issue public.issues;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into current_issue from public.issues where id = target_issue for update;
  if current_issue.id is null then
    raise exception 'Issue not found';
  end if;
  if current_issue.reporter_id <> auth.uid() then
    raise exception 'Only the original reporter can repost this issue';
  end if;
  if current_issue.status = 'resolved' then
    raise exception 'A verified issue cannot be reposted';
  end if;
  if current_issue.live_until > now() then
    raise exception 'This issue is already visible in Live Issues';
  end if;

  update public.issues
  set live_until = now() + interval '24 hours',
      last_reposted_at = now(),
      repost_count = repost_count + 1
  where id = target_issue
  returning * into updated_issue;

  insert into public.issue_comments(issue_id, author_id, body, comment_kind)
  values (target_issue, auth.uid(), 'Reposted this unresolved issue to Live Issues for another 24 hours.', 'repost');

  return updated_issue;
end;
$$;

create or replace function public.submit_issue_work_done(
  target_issue uuid,
  work_note text,
  proof_paths text[] default '{}'
)
returns public.issues
language plpgsql
security definer
set search_path = public
as $$
declare
  current_issue public.issues;
  updated_issue public.issues;
  clean_note text := nullif(btrim(coalesce(work_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into current_issue from public.issues where id = target_issue for update;
  if current_issue.id is null then
    raise exception 'Issue not found';
  end if;
  if current_issue.reporter_id <> auth.uid() then
    raise exception 'Only the original reporter can submit this update';
  end if;
  if current_issue.status = 'resolved' then
    raise exception 'This issue is already verified';
  end if;
  if clean_note is null and coalesce(array_length(proof_paths, 1), 0) = 0 then
    raise exception 'Add a note or proof image';
  end if;
  if char_length(coalesce(clean_note, '')) > 2000 then
    raise exception 'Work update is too long';
  end if;
  if coalesce(array_length(proof_paths, 1), 0) > 4 then
    raise exception 'Upload at most four proof images';
  end if;
  if exists (
    select 1
    from unnest(coalesce(proof_paths, '{}')) as proof_path
    where proof_path not like auth.uid()::text || '/reflections/%'
       or not exists (
         select 1 from storage.objects object
         where object.bucket_id = 'evidence' and object.name = proof_path
       )
  ) then
    raise exception 'Invalid proof image';
  end if;

  update public.issues
  set status = 'fixed',
      live_until = greatest(live_until, now() + interval '24 hours'),
      verified_at = null,
      verified_by = null
  where id = target_issue
  returning * into updated_issue;

  insert into public.issue_status_updates(issue_id, actor_id, old_status, new_status, note, evidence_paths)
  values (target_issue, auth.uid(), current_issue.status, 'fixed', coalesce(clean_note, 'Work completed; proof submitted for verification.'), coalesce(proof_paths, '{}'));

  insert into public.issue_comments(issue_id, author_id, body, comment_kind, media_paths)
  values (target_issue, auth.uid(), coalesce(clean_note, 'Work completed; proof submitted for verification.'), 'work_done', coalesce(proof_paths, '{}'));

  return updated_issue;
end;
$$;

create or replace function public.verify_issue(
  target_issue uuid,
  verification_note text default null
)
returns public.issues
language plpgsql
security definer
set search_path = public
as $$
declare
  current_issue public.issues;
  updated_issue public.issues;
  caller_role public.app_role;
  clean_note text := nullif(btrim(coalesce(verification_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select role into caller_role from public.profiles where id = auth.uid();
  if caller_role not in ('inspector', 'pmu', 'dosje_admin') then
    raise exception 'Independent inspector or PMU verification required';
  end if;

  select * into current_issue from public.issues where id = target_issue for update;
  if current_issue.id is null then
    raise exception 'Issue not found';
  end if;
  if current_issue.reporter_id = auth.uid() then
    raise exception 'The reporter cannot verify their own issue';
  end if;
  if current_issue.status <> 'fixed' then
    raise exception 'Work-done proof must be submitted before verification';
  end if;
  if caller_role = 'inspector' and not exists (
    select 1 from public.inspection_assignments assignment
    where assignment.issue_id = target_issue and assignment.inspector_id = auth.uid()
  ) then
    raise exception 'This issue is not assigned to you';
  end if;

  update public.issues
  set status = 'resolved',
      resolved_at = now(),
      verified_at = now(),
      verified_by = auth.uid(),
      live_until = now()
  where id = target_issue
  returning * into updated_issue;

  insert into public.issue_status_updates(issue_id, actor_id, old_status, new_status, note)
  values (target_issue, auth.uid(), current_issue.status, 'resolved', coalesce(clean_note, 'Proof checked. Issue verified and closed.'));

  insert into public.issue_comments(issue_id, author_id, body, is_official, comment_kind)
  values (target_issue, auth.uid(), coalesce(clean_note, 'Proof checked. Issue verified and closed.'), true, 'verification');

  return updated_issue;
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
    where name = any(reflection.media_paths)
      and (
        public.is_institute_member(issue.institute_id)
        or public.is_platform_role(array['pmu'::public.app_role, 'inspector'::public.app_role, 'dosje_admin'::public.app_role])
      )
  )
);

revoke all on function public.add_issue_reflection(uuid, text, text[]) from public;
revoke all on function public.repost_issue(uuid) from public;
revoke all on function public.submit_issue_work_done(uuid, text, text[]) from public;
revoke all on function public.verify_issue(uuid, text) from public;

grant execute on function public.add_issue_reflection(uuid, text, text[]) to authenticated;
grant execute on function public.repost_issue(uuid) to authenticated;
grant execute on function public.submit_issue_work_done(uuid, text, text[]) to authenticated;
grant execute on function public.verify_issue(uuid, text) to authenticated;
