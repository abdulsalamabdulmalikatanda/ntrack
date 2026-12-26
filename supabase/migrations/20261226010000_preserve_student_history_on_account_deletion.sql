-- Preserve academic student records when a Super Admin removes a student's login.
-- profiles.id becomes an application-owned historical identity key rather than an Auth FK.
alter table public.profiles
  drop constraint if exists profiles_id_fkey;

alter table public.profiles
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

create index if not exists profiles_deleted_at_idx
  on public.profiles (organisation_id, deleted_at)
  where deleted_at is not null;

comment on column public.profiles.deleted_at is
  'When the account login was permanently removed; academic history remains linked to this profile.';
