-- Allow each authenticated account to maintain only its own editable profile fields.
-- Identity, role, organisation, approval and activation fields remain server-controlled.

revoke update on table public.profiles from authenticated;
grant update (full_name, phone, avatar_url) on table public.profiles to authenticated;

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
on public.profiles
for update
to authenticated
using (
  id = (select auth.uid())
  and is_active = true
)
with check (
  id = (select auth.uid())
  and is_active = true
);
