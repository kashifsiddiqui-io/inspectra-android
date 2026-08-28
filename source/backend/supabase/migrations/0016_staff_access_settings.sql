-- Paste this in the Supabase SQL Editor so Settings → staff access code works.
-- Plain demo code: KBNU02
-- The plaintext is hashed; the app never stores the code.

create extension if not exists pgcrypto with schema extensions;

create or replace function public.hash_staff_access_code(raw_code text)
returns text
language plpgsql
stable
as $$
begin
  begin
    return encode(extensions.digest(lower(btrim(coalesce(raw_code, ''))), 'sha256'), 'hex');
  exception
    when undefined_function then
      return encode(digest(lower(btrim(coalesce(raw_code, ''))), 'sha256'), 'hex');
  end;
end;
$$;

create or replace function public.complete_identity_verification(
  new_institute_name text,
  new_department_name text,
  new_student_uin text default null,
  new_staff_access_code text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  target_institute uuid;
  rule_record public.institute_identity_rules;
  code_record public.staff_access_codes;
  result public.profiles;
  redemption_id uuid;
  clean_uin text := nullif(upper(btrim(coalesce(new_student_uin, ''))), '');
  clean_department text := nullif(btrim(coalesce(new_department_name, '')), '');
  clean_staff_code text := nullif(upper(btrim(coalesce(new_staff_access_code, ''))), '');
  code_digest text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if clean_department is null or char_length(clean_department) > 100 then raise exception 'DEPARTMENT_INVALID'; end if;

  select m.institute_id into target_institute
  from public.institute_memberships m
  join public.institutes i on i.id = m.institute_id
  where m.user_id = auth.uid() and m.status = 'approved'
    and public.normalize_institute_name(i.name) = public.normalize_institute_name(new_institute_name)
  order by m.verified_at desc nulls last, m.created_at desc
  limit 1;

  if target_institute is null then
    select m.institute_id into target_institute
    from public.institute_memberships m
    where m.user_id = auth.uid() and m.status = 'approved'
    order by m.verified_at desc nulls last, m.created_at desc
    limit 1;
  end if;

  if target_institute is null then raise exception 'VERIFICATION_INFORMATION_MISMATCH'; end if;

  if clean_staff_code is not null then
    code_digest := public.hash_staff_access_code(clean_staff_code);

    select * into code_record
    from public.staff_access_codes
    where institute_id = target_institute
      and active = true
      and (expires_at is null or expires_at > now())
      and uses_count < max_uses
      and staff_access_codes.code_hash = code_digest
    for update;

    if code_record.id is null then
      select * into code_record
      from public.staff_access_codes
      where active = true
        and (expires_at is null or expires_at > now())
        and uses_count < max_uses
        and staff_access_codes.code_hash = code_digest
      order by created_at desc
      limit 1
      for update;
    end if;

    if code_record.id is null then raise exception 'STAFF_CODE_INVALID'; end if;

    insert into public.staff_code_redemptions(code_id, user_id)
    values (code_record.id, auth.uid())
    on conflict (code_id, user_id) do nothing
    returning id into redemption_id;

    if redemption_id is not null then
      update public.staff_access_codes
      set uses_count = uses_count + 1
      where id = code_record.id;
    end if;

    insert into public.institute_memberships(institute_id, user_id, role, status, verified_at)
    values (code_record.institute_id, auth.uid(), 'staff', 'approved', now())
    on conflict (institute_id, user_id) do update
      set role = 'staff', status = 'approved', verified_at = coalesce(institute_memberships.verified_at, now());

    update public.profiles
    set department_name = clean_department,
        institute_name = coalesce(nullif(btrim(coalesce(new_institute_name, '')), ''), institute_name),
        role = 'staff',
        staff_verified_at = now(),
        identity_verified_at = coalesce(identity_verified_at, now())
    where id = auth.uid()
    returning * into result;

    return result;
  end if;

  if clean_uin is null or clean_uin !~ '^[A-Z0-9-]{6,40}$' then raise exception 'STUDENT_UIN_INVALID'; end if;
  select * into rule_record from public.institute_identity_rules where institute_id = target_institute and is_active = true;
  if rule_record.institute_id is null or position(upper(rule_record.student_uin_marker) in clean_uin) = 0 then
    raise exception 'VERIFICATION_INFORMATION_MISMATCH';
  end if;
  update public.profiles
  set student_uin = clean_uin, department_name = clean_department, identity_verified_at = now()
  where id = auth.uid()
  returning * into result;
  return result;
end;
$$;

grant execute on function public.complete_identity_verification(text, text, text, text) to authenticated;

-- Same hashed demo code on every institute, including the seeded demo workspace.
-- Plaintext to enter in Settings: KBNU02
insert into public.staff_access_codes (institute_id, code_hash, label, max_uses, expires_at, active)
select i.id,
       public.hash_staff_access_code('KBNU02'),
       'Inspectra staff access',
       200,
       null,
       true
from public.institutes i
where not exists (
  select 1
  from public.staff_access_codes code
  where code.institute_id = i.id
    and code.code_hash = public.hash_staff_access_code('KBNU02')
    and code.active = true
);

update public.staff_access_codes
set active = true,
    expires_at = null,
    max_uses = greatest(max_uses, 200)
where code_hash = public.hash_staff_access_code('KBNU02');
