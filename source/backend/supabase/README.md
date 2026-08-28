# Oculus / PRAHARI Supabase backend

This folder is the production-shaped backend for SIH26095. It keeps vulnerable-person data private: all issue, evidence, chat and community reads are scoped to approved members of an institute. A public dashboard must use a separate aggregate-only view/API, never these raw tables.

## One-time Supabase setup

1. In the Supabase dashboard for this project, open **SQL Editor** and run `migrations/0001_prahari_core.sql` once.
2. Run `seed.sql` only for the hackathon demo institute.
3. In **Authentication → Providers**, enable Google. Add your deployed URL and `http://localhost:5174` to the allowed redirect URLs. Do not enable an email domain as “verified” until the institute approval workflow is ready.
4. Create a first PMU/admin user via SQL after that person signs in. Promote only trusted test accounts, for example:

```sql
update public.profiles set role = 'pmu', verification = 'verified' where id = '<AUTH_USER_UUID>';
insert into public.institute_memberships(institute_id, user_id, role, status, verified_at)
values ('11111111-1111-1111-1111-111111111111', '<AUTH_USER_UUID>', 'pmu', 'approved', now())
on conflict (institute_id, user_id) do update set status = 'approved', role = 'pmu', verified_at = now();
```

5. For each ordinary demo user, approve their membership after they request access:

```sql
update public.profiles set verification = 'verified' where id = '<AUTH_USER_UUID>';
update public.institute_memberships set status = 'approved', verified_at = now(), verified_by = '<PMU_AUTH_USER_UUID>'
where institute_id = '11111111-1111-1111-1111-111111111111' and user_id = '<AUTH_USER_UUID>';
```

## What the schema provides

- Google-authenticated user profiles with non-client-editable roles and verification state.
- Institute-scoped Live Issues, comments, confirmations, timeline/status updates and private evidence bucket.
- Private community invite/request flow; invite links create a request, never automatic entry.
- PRD role boundaries: staff can update work, only independent inspector/PMU roles resolve or reopen an issue.
- Deterministic rotation function that excludes staff connected to the target institute and inspectors assigned there in the last 30 days, with an audit record.
- Supabase Realtime tables for issues, comments, status updates and community messages.

## Security rule

The browser uses the publishable Supabase key only. Never put `service_role`, Google OAuth secrets, or a database password in the frontend or a git-tracked file. Privileged verification/role changes happen in the dashboard or a future protected Edge Function.
