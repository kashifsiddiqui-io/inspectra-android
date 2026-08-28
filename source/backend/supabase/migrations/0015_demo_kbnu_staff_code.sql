-- Temporary presentation-only staff code. Run after 0011 and 0014.
-- Plain code: KBNU02. It is hashed before storage and expires automatically.
-- Remove or deactivate this code after the demo.

create extension if not exists pgcrypto with schema extensions;

insert into public.staff_access_codes (institute_id, code_hash, label, max_uses, expires_at, active)
select i.id,
       encode(extensions.digest(lower('KBNU02'), 'sha256'), 'hex'),
       'SIH demo staff access',
       3,
       now() + interval '3 days',
       true
from public.institutes i
where public.normalize_institute_name(i.name) = public.normalize_institute_name('Khaja Bandanawaz University')
  and not exists (
    select 1 from public.staff_access_codes code
    where code.institute_id = i.id
      and code.code_hash = encode(extensions.digest(lower('KBNU02'), 'sha256'), 'hex')
      and code.active = true
  );

do $$
begin
  if not exists (
    select 1 from public.staff_access_codes code
    join public.institutes i on i.id = code.institute_id
    where public.normalize_institute_name(i.name) = public.normalize_institute_name('Khaja Bandanawaz University')
      and code.code_hash = encode(extensions.digest(lower('KBNU02'), 'sha256'), 'hex')
      and code.active = true
  ) then
    raise exception 'Institute not found. Update the institute name in this script to exactly match your institutes table.';
  end if;
end $$;
