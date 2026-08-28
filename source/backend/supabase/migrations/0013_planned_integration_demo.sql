-- Inspectra planned-integration demo records.
-- These tables record requests and schedules only. They never create a CCTV,
-- video-conference, analytics, or government-system connection.

create table if not exists public.planned_integration_requests (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  integration_kind text not null check (integration_kind in (
    'cctv', 'surprise_vc', 'random_assignment', 'attendance_analytics',
    'anomaly_analytics', 'pmu_dashboard'
  )),
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'cancelled')),
  is_demo boolean not null default true,
  note text check (char_length(coalesce(note, '')) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.surprise_vc_checks (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  participant_id uuid references public.profiles(id) on delete set null,
  scheduled_for timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled', 'completed')),
  is_demo boolean not null default true,
  audit_note text check (char_length(coalesce(audit_note, '')) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists planned_integration_requests_institute_created_idx
  on public.planned_integration_requests (institute_id, created_at desc);
create index if not exists surprise_vc_checks_institute_scheduled_idx
  on public.surprise_vc_checks (institute_id, scheduled_for desc);

drop trigger if exists planned_integration_requests_updated_at on public.planned_integration_requests;
create trigger planned_integration_requests_updated_at
before update on public.planned_integration_requests
for each row execute procedure public.set_updated_at();

drop trigger if exists surprise_vc_checks_updated_at on public.surprise_vc_checks;
create trigger surprise_vc_checks_updated_at
before update on public.surprise_vc_checks
for each row execute procedure public.set_updated_at();

alter table public.planned_integration_requests enable row level security;
alter table public.surprise_vc_checks enable row level security;

drop policy if exists "platform reads planned integration requests" on public.planned_integration_requests;
create policy "platform reads planned integration requests"
on public.planned_integration_requests for select
using (public.is_platform_role(array['pmu'::public.app_role, 'dosje_admin'::public.app_role]));

drop policy if exists "platform reads surprise vc checks" on public.surprise_vc_checks;
create policy "platform reads surprise vc checks"
on public.surprise_vc_checks for select
using (public.is_platform_role(array['pmu'::public.app_role, 'dosje_admin'::public.app_role]));

create or replace function public.request_planned_integration(
  target_institute uuid,
  target_kind text,
  request_note text default null
)
returns public.planned_integration_requests
language plpgsql
security definer
set search_path = public
as $$
declare created public.planned_integration_requests;
begin
  if not public.is_platform_role(array['pmu'::public.app_role, 'dosje_admin'::public.app_role]) then
    raise exception 'PMU role required';
  end if;
  if target_kind not in ('cctv', 'surprise_vc', 'random_assignment', 'attendance_analytics', 'anomaly_analytics', 'pmu_dashboard') then
    raise exception 'Unsupported planned integration';
  end if;

  insert into public.planned_integration_requests (institute_id, requested_by, integration_kind, note)
  values (target_institute, auth.uid(), target_kind, nullif(btrim(coalesce(request_note, '')), ''))
  returning * into created;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'planned_integration_requested', 'planned_integration_requests', created.id,
    jsonb_build_object('kind', target_kind, 'is_demo', true));
  return created;
end;
$$;

create or replace function public.schedule_demo_surprise_vc(
  target_institute uuid,
  target_participant uuid,
  target_time timestamptz,
  note text default null
)
returns public.surprise_vc_checks
language plpgsql
security definer
set search_path = public
as $$
declare created public.surprise_vc_checks;
begin
  if not public.is_platform_role(array['pmu'::public.app_role, 'dosje_admin'::public.app_role]) then
    raise exception 'PMU role required';
  end if;
  if target_time < now() - interval '5 minutes' then
    raise exception 'Choose a future VC time';
  end if;

  insert into public.surprise_vc_checks (institute_id, requested_by, participant_id, scheduled_for, audit_note)
  values (target_institute, auth.uid(), target_participant, target_time, nullif(btrim(coalesce(note, '')), ''))
  returning * into created;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'demo_surprise_vc_scheduled', 'surprise_vc_checks', created.id,
    jsonb_build_object('is_demo', true, 'scheduled_for', target_time));
  return created;
end;
$$;

revoke all on function public.request_planned_integration(uuid, text, text) from public;
revoke all on function public.schedule_demo_surprise_vc(uuid, uuid, timestamptz, text) from public;
grant execute on function public.request_planned_integration(uuid, text, text) to authenticated;
grant execute on function public.schedule_demo_surprise_vc(uuid, uuid, timestamptz, text) to authenticated;
