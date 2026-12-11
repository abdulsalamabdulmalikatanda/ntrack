alter table public.profiles
  add column if not exists department text
    check (department is null or length(btrim(department)) between 2 and 120);

alter table public.account_invitations
  add column if not exists invited_full_name text
    check (invited_full_name is null or length(btrim(invited_full_name)) between 1 and 160),
  add column if not exists department text
    check (department is null or length(btrim(department)) between 2 and 120);

create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_organisation_id uuid;
  v_full_name text;
  v_phone text;
  v_programme text;
  v_courses text[];
  v_registration_status text;
  v_invitation public.account_invitations%rowtype;
begin
  select o.id into v_organisation_id
  from public.organisations as o
  where o.slug = 'ontels-academy' and o.is_active = true;

  if v_organisation_id is null then
    raise exception 'OnTels Academy organisation configuration is missing.'
      using errcode = '55000';
  end if;

  select ai.* into v_invitation
  from public.account_invitations as ai
  where ai.organisation_id = v_organisation_id
    and ai.email = pg_catalog.lower(NEW.email)
    and ai.status = 'pending'
    and ai.expires_at > pg_catalog.now()
  order by ai.created_at desc
  limit 1
  for update;

  if found then
    insert into public.profiles (
      id, organisation_id, role, full_name, email, department,
      is_active, approval_status
    )
    values (
      NEW.id, v_organisation_id, v_invitation.invited_role,
      coalesce(v_invitation.invited_full_name,
        nullif(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
        pg_catalog.split_part(NEW.email, '@', 1)),
      pg_catalog.lower(NEW.email), v_invitation.department,
      true, 'approved'
    )
    on conflict (id) do update
      set organisation_id = excluded.organisation_id,
          role = excluded.role,
          full_name = excluded.full_name,
          email = excluded.email,
          department = excluded.department,
          is_active = true,
          approval_status = 'approved',
          updated_at = pg_catalog.now();
    return NEW;
  end if;

  v_full_name := coalesce(
    nullif(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    nullif(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    nullif(pg_catalog.split_part(NEW.email, '@', 1), '')
  );
  if v_full_name is null then v_full_name := 'New student'; end if;
  v_phone := nullif(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone'), '');
  v_programme := nullif(pg_catalog.btrim(
    coalesce(NEW.raw_user_meta_data ->> 'program',
             NEW.raw_user_meta_data ->> 'programme')
  ), '');

  select coalesce(
    pg_catalog.array_agg(pg_catalog.btrim(course_name)),
    array[]::text[]
  )
  into v_courses
  from pg_catalog.unnest(
    pg_catalog.regexp_split_to_array(
      coalesce(NEW.raw_user_meta_data ->> 'course', ''), ','
    )
  ) as course_name
  where pg_catalog.btrim(course_name) <> '';

  if v_phone is not null and v_programme is not null
     and pg_catalog.cardinality(v_courses) > 0 then
    v_registration_status := 'pending';
  else
    v_registration_status := 'review_required';
  end if;

  insert into public.profiles (
    id, organisation_id, role, full_name, email, phone,
    is_active, approval_status
  )
  values (
    NEW.id, v_organisation_id, 'student', v_full_name,
    pg_catalog.lower(NEW.email), v_phone, true, v_registration_status
  )
  on conflict (id) do nothing;

  insert into public.student_registrations (
    profile_id, organisation_id, programme_name,
    selected_course_names, status, submitted_at
  )
  values (
    NEW.id, v_organisation_id, v_programme, v_courses,
    v_registration_status,
    case when v_registration_status = 'pending' then pg_catalog.now() else null end
  )
  on conflict (profile_id) do nothing;
  return NEW;
end;
$function$;

create or replace function private.handle_auth_user_email_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if OLD.email_confirmed_at is null and NEW.email_confirmed_at is not null then
    update public.account_invitations
    set status = 'accepted',
        accepted_profile_id = NEW.id,
        accepted_at = pg_catalog.now()
    where email = pg_catalog.lower(NEW.email)
      and status = 'pending'
      and expires_at > pg_catalog.now();
  end if;
  return NEW;
end;
$function$;

drop trigger if exists on_auth_user_email_confirmed on auth.users;
create trigger on_auth_user_email_confirmed
after update of email_confirmed_at on auth.users
for each row execute function private.handle_auth_user_email_confirmed();

revoke all on function private.handle_auth_user_email_confirmed() from public, anon, authenticated;
