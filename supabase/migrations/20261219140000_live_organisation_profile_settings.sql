-- Allow an active Super Admin to update the organisation's persisted identity/contact settings.
-- Operational policy controls remain deliberately out of scope until their backend consumers are wired.

alter table public.audit_logs drop constraint if exists audit_logs_entity_type_check;
alter table public.audit_logs
  add constraint audit_logs_entity_type_check
  check (entity_type = any (array[
    'account_invitation','profile','student_registration','academic_period','programme',
    'course','batch','instructor_assignment','student_enrolment','timetable','class_session',
    'attendance','certificate','device','organisation'
  ]::text[]));

create or replace function private.update_organisation_profile_settings(
  p_name text,
  p_timezone text,
  p_contact_email text default null,
  p_contact_phone text default null
)
returns table (
  id uuid,
  name text,
  timezone text,
  contact_email text,
  contact_phone text,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor public.profiles%rowtype;
  v_org public.organisations%rowtype;
begin
  select * into v_actor
  from public.profiles
  where profiles.id = (select auth.uid())
    and profiles.is_active = true
    and profiles.role = 'super_admin';

  if not found then
    raise exception 'Only an active Super Admin can update institution settings.'
      using errcode = '42501';
  end if;

  if nullif(pg_catalog.btrim(p_name), '') is null or pg_catalog.length(pg_catalog.btrim(p_name)) > 120 then
    raise exception 'Enter an institution name between 1 and 120 characters.'
      using errcode = '22023';
  end if;

  if not exists (select 1 from pg_catalog.pg_timezone_names as zones where zones.name = p_timezone) then
    raise exception 'Select a valid time zone.'
      using errcode = '22023';
  end if;

  if p_contact_email is not null
     and nullif(pg_catalog.btrim(p_contact_email), '') is not null
     and p_contact_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$' then
    raise exception 'Enter a valid contact email address.'
      using errcode = '22023';
  end if;

  update public.organisations
  set name = pg_catalog.btrim(p_name),
      timezone = p_timezone,
      contact_email = nullif(pg_catalog.btrim(p_contact_email), ''),
      contact_phone = nullif(pg_catalog.btrim(p_contact_phone), '')
  where organisations.id = v_actor.organisation_id
    and organisations.is_active = true
  returning * into v_org;

  if not found then
    raise exception 'The active institution could not be found.'
      using errcode = 'P0002';
  end if;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  ) values (
    v_org.id, v_actor.id, 'super_admin', 'organisation.settings_updated',
    'organisation', v_org.id, 'success',
    'Institution identity and contact settings updated.',
    jsonb_build_object('fields', jsonb_build_array('name', 'timezone', 'contact_email', 'contact_phone'))
  );

  return query
  select v_org.id, v_org.name, v_org.timezone, v_org.contact_email, v_org.contact_phone, v_org.updated_at;
end;
$function$;

revoke all on function private.update_organisation_profile_settings(text, text, text, text) from public, anon, authenticated;
grant execute on function private.update_organisation_profile_settings(text, text, text, text) to authenticated;

create or replace function public.update_organisation_profile_settings(
  p_name text,
  p_timezone text,
  p_contact_email text default null,
  p_contact_phone text default null
)
returns table (
  id uuid,
  name text,
  timezone text,
  contact_email text,
  contact_phone text,
  updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.update_organisation_profile_settings(
    p_name, p_timezone, p_contact_email, p_contact_phone
  );
$function$;

revoke all on function public.update_organisation_profile_settings(text, text, text, text) from public, anon;
grant execute on function public.update_organisation_profile_settings(text, text, text, text) to authenticated;
