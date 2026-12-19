create or replace function private.sync_profile_email_from_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if NEW.email is distinct from OLD.email then
    update public.profiles
    set email = pg_catalog.lower(NEW.email),
        updated_at = pg_catalog.now()
    where id = NEW.id;
  end if;
  return NEW;
end;
$function$;

revoke all on function private.sync_profile_email_from_auth() from public, anon, authenticated;

drop trigger if exists on_auth_user_email_synced_to_profile on auth.users;
create trigger on_auth_user_email_synced_to_profile
after update of email on auth.users
for each row
when (OLD.email is distinct from NEW.email)
execute function private.sync_profile_email_from_auth();
