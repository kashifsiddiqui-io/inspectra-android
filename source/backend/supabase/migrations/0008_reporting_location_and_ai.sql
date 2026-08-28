-- Clarus report location + persistent AI guidance chat.
-- Run after 0007_profile_campus_map.sql.

alter table public.issues
  add column if not exists reported_latitude numeric(9,6),
  add column if not exists reported_longitude numeric(9,6),
  add column if not exists reporter_institute_name text check (char_length(reporter_institute_name) <= 140);

alter table public.issues
  drop constraint if exists issues_report_coordinates_pair_check;

alter table public.issues
  add constraint issues_report_coordinates_pair_check check (
    (reported_latitude is null and reported_longitude is null)
    or (
      reported_latitude between -90 and 90
      and reported_longitude between -180 and 180
    )
  );

create index if not exists issues_reported_coordinates_idx
  on public.issues (reported_latitude, reported_longitude)
  where reported_latitude is not null;

create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  sender text not null check (sender in ('user', 'assistant')),
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists ai_messages_conversation_created_idx
  on public.ai_messages (conversation_id, created_at);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

drop policy if exists "users read own ai conversation" on public.ai_conversations;
create policy "users read own ai conversation"
  on public.ai_conversations for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "users read own ai messages" on public.ai_messages;
create policy "users read own ai messages"
  on public.ai_messages for select to authenticated
  using (exists (
    select 1 from public.ai_conversations c
    where c.id = ai_messages.conversation_id and c.user_id = auth.uid()
  ));

-- Browser clients cannot write arbitrary assistant messages. This safe RPC stores the
-- user question and a deterministic guidance reply. Replace only the reply-generation
-- block with an authenticated Edge Function when connecting a production AI model.
create or replace function public.send_ai_message(message_body text)
returns public.ai_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  current_conversation uuid;
  reply_text text;
  assistant_message public.ai_messages;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if char_length(trim(coalesce(message_body, ''))) not between 1 and 2000 then
    raise exception 'Write a message between 1 and 2000 characters';
  end if;

  insert into public.ai_conversations (user_id, updated_at)
  values (auth.uid(), now())
  on conflict (user_id) do update set updated_at = now()
  returning id into current_conversation;

  insert into public.ai_messages (conversation_id, sender, body)
  values (current_conversation, 'user', trim(message_body));

  reply_text := case
    when lower(message_body) ~ '(fire|injur|emergency|danger|collapse|electric shock)' then
      'This may be urgent. Move people away from immediate danger, contact on-site emergency support, then post a short report with a precise location and photo only if it is safe.'
    when lower(message_body) ~ '(priority|urgent|high|medium|low)' then
      'Choose Urgent only for an immediate safety risk. Choose High when service or safety is seriously affected, Medium for a clear problem needing timely action, and Low for a non-urgent improvement.'
    when lower(message_body) ~ '(category|type|classif)' then
      'Describe what is physically wrong first, then choose the closest category: maintenance, hygiene, food, healthcare, staff conduct, safety, financial irregularity, welfare, or other.'
    else
      'I can help turn this into a clear report. Include what happened, the exact campus area, who may be affected, and a photo only when it is safe and relevant. Avoid private personal details.'
  end;

  insert into public.ai_messages (conversation_id, sender, body)
  values (current_conversation, 'assistant', reply_text)
  returning * into assistant_message;

  return assistant_message;
end;
$$;

grant execute on function public.send_ai_message(text) to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ai_messages'
  ) then
    alter publication supabase_realtime add table public.ai_messages;
  end if;
end;
$$;
