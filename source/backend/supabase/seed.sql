-- Demo-only seed data. Do not use real resident details or real institute evidence in a hackathon demo.
insert into public.institutes (id, name, scheme_type, address, district, state, compliance_score)
values ('11111111-1111-1111-1111-111111111111', 'Aasra Elder Care Home', 'Senior citizen care institute', 'Demo address only', 'Demo District', 'Maharashtra', 72)
on conflict (id) do update set name = excluded.name, compliance_score = excluded.compliance_score;
