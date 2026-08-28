-- Optional safe performance update for Oculus.
-- Run once after the core, profile-customization, username-safety,
-- and institute-onboarding SQL files. It does not change or delete user data.

-- Makes the profile and Live Issues identity lookups fast as the demo grows.
create index if not exists issues_reporter_created_idx
  on public.issues (reporter_id, created_at desc);

create index if not exists profiles_institute_name_lower_idx
  on public.profiles (lower(institute_name));

-- The username unique constraint from the core migration already protects
-- same-Gmail / same-profile onboarding and duplicate usernames.
