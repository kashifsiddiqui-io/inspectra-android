-- HACKATHON DEMO ONLY
-- Lets a Google-authenticated user enter only the seeded Aasra demo institute.
-- Do not use this function for a real institute with sensitive resident information.

create or replace function public.enter_demo_workspace()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.profiles
  set verification = 'verified'
  where id = auth.uid();

  insert into public.institute_memberships (
    institute_id,
    user_id,
    role,
    status,
    verified_at
  )
  values (
    '11111111-1111-1111-1111-111111111111',
    auth.uid(),
    'beneficiary',
    'approved',
    now()
  )
  on conflict (institute_id, user_id)
  do update set
    status = 'approved',
    verified_at = now();
end;
$$;
