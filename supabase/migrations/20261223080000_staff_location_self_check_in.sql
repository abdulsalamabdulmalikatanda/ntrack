-- Staff self-check-in is separate from student session attendance and QR credentials.
-- Location coordinates are configured by an approved Super Admin and are not exposed to staff.

create table if not exists public.organisation_staff_attendance_locations (
  organisation_id uuid primary key references public.organisations(id) on delete restrict,
  latitude numeric(10,7) not null check (latitude between -90 and 90),
  longitude numeric(10,7) not null check (longitude between -180 and 180),
  radius_meters smallint not null default 100 check (radius_meters between 50 and 500),
  is_active boolean not null default true,
  updated_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.staff_attendance_records (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  staff_profile_id uuid not null references public.profiles(id) on delete restrict,
  attendance_date date not null,
  check_in_at timestamptz not null default pg_catalog.now(),
  check_in_method text not null default 'location_self_check_in'
    check (check_in_method = 'location_self_check_in'),
  location_accuracy_meters numeric(7,2) not null check (location_accuracy_meters between 0 and 150),
  distance_from_institution_meters numeric(8,2) not null check (distance_from_institution_meters >= 0),
  allowed_radius_meters smallint not null check (allowed_radius_meters between 50 and 500),
  created_at timestamptz not null default pg_catalog.now(),
  constraint staff_attendance_one_checkin_per_day unique (organisation_id, staff_profile_id, attendance_date)
);

create index if not exists staff_attendance_records_org_date_idx
  on public.staff_attendance_records (organisation_id, attendance_date desc);
create index if not exists staff_attendance_records_staff_date_idx
  on public.staff_attendance_records (staff_profile_id, attendance_date desc);

alter table public.organisation_staff_attendance_locations enable row level security;
alter table public.staff_attendance_records enable row level security;
revoke all on public.organisation_staff_attendance_locations from public, anon, authenticated;
revoke all on public.staff_attendance_records from public, anon, authenticated;

create or replace function private.get_organisation_staff_attendance_location_settings()
returns table (
  latitude numeric,
  longitude numeric,
  radius_meters smallint,
  is_active boolean,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor public.profiles%rowtype;
begin
  select p.* into v_actor
  from public.profiles p
  where p.id = (select auth.uid())
    and p.is_active = true
    and p.approval_status = 'approved'
    and p.role = 'super_admin'
    and p.organisation_id is not null;

  if not found then
    raise exception 'Only an active, approved Super Admin can manage the institution attendance location.'
      using errcode = '42501';
  end if;

  return query
  select l.latitude, l.longitude, l.radius_meters, l.is_active, l.updated_at
  from public.organisation_staff_attendance_locations l
  where l.organisation_id = v_actor.organisation_id;
end;
$function$;

create or replace function public.get_organisation_staff_attendance_location_settings()
returns table (
  latitude numeric,
  longitude numeric,
  radius_meters smallint,
  is_active boolean,
  updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.get_organisation_staff_attendance_location_settings();
$function$;

create or replace function private.update_organisation_staff_attendance_location_settings(
  p_latitude numeric,
  p_longitude numeric,
  p_radius_meters smallint
)
returns table (
  latitude numeric,
  longitude numeric,
  radius_meters smallint,
  is_active boolean,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor public.profiles%rowtype;
  v_location public.organisation_staff_attendance_locations%rowtype;
begin
  select p.* into v_actor
  from public.profiles p
  where p.id = (select auth.uid())
    and p.is_active = true
    and p.approval_status = 'approved'
    and p.role = 'super_admin'
    and p.organisation_id is not null;

  if not found then
    raise exception 'Only an active, approved Super Admin can configure the institution attendance location.'
      using errcode = '42501';
  end if;

  if p_latitude is null or p_latitude < -90 or p_latitude > 90
     or p_longitude is null or p_longitude < -180 or p_longitude > 180 then
    raise exception 'Provide a valid institution latitude and longitude.'
      using errcode = '22023';
  end if;

  if p_radius_meters is null or p_radius_meters < 50 or p_radius_meters > 500 then
    raise exception 'The attendance radius must be between 50 and 500 metres.'
      using errcode = '22023';
  end if;

  insert into public.organisation_staff_attendance_locations (
    organisation_id, latitude, longitude, radius_meters, is_active, updated_by
  )
  values (
    v_actor.organisation_id, p_latitude, p_longitude, p_radius_meters, true, v_actor.id
  )
  on conflict (organisation_id) do update
    set latitude = excluded.latitude,
        longitude = excluded.longitude,
        radius_meters = excluded.radius_meters,
        is_active = true,
        updated_by = excluded.updated_by,
        updated_at = pg_catalog.now()
  returning * into v_location;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  values (
    v_actor.organisation_id, v_actor.id, 'super_admin',
    'organisation.attendance_location_updated', 'organisation',
    v_actor.organisation_id, 'success',
    'Institution geofence configured for staff physical attendance.',
    pg_catalog.jsonb_build_object(
      'radius_meters', v_location.radius_meters,
      'location_configured', true
    )
  );

  return query
  select v_location.latitude, v_location.longitude, v_location.radius_meters,
         v_location.is_active, v_location.updated_at;
end;
$function$;

create or replace function public.update_organisation_staff_attendance_location_settings(
  p_latitude numeric,
  p_longitude numeric,
  p_radius_meters smallint
)
returns table (
  latitude numeric,
  longitude numeric,
  radius_meters smallint,
  is_active boolean,
  updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.update_organisation_staff_attendance_location_settings(
    p_latitude, p_longitude, p_radius_meters
  );
$function$;

create or replace function private.get_my_staff_attendance_status()
returns table (
  attendance_date date,
  timezone text,
  location_configured boolean,
  radius_meters smallint,
  check_in_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor public.profiles%rowtype;
begin
  select p.* into v_actor
  from public.profiles p
  where p.id = (select auth.uid())
    and p.is_active = true
    and p.approval_status = 'approved'
    and p.role = 'instructor'
    and p.organisation_id is not null;

  if not found then
    raise exception 'An active, approved Instructor account is required.'
      using errcode = '42501';
  end if;

  return query
  select (pg_catalog.now() at time zone o.timezone)::date,
         o.timezone,
         coalesce(l.is_active, false),
         l.radius_meters,
         r.check_in_at
  from public.organisations o
  left join public.organisation_staff_attendance_locations l
    on l.organisation_id = o.id and l.is_active = true
  left join public.staff_attendance_records r
    on r.organisation_id = o.id
   and r.staff_profile_id = v_actor.id
   and r.attendance_date = (pg_catalog.now() at time zone o.timezone)::date
  where o.id = v_actor.organisation_id and o.is_active = true;
end;
$function$;

create or replace function public.get_my_staff_attendance_status()
returns table (
  attendance_date date,
  timezone text,
  location_configured boolean,
  radius_meters smallint,
  check_in_at timestamptz
)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.get_my_staff_attendance_status();
$function$;

create or replace function private.list_my_staff_attendance_history(p_limit integer default 60)
returns table (
  attendance_record_id uuid,
  attendance_date date,
  check_in_at timestamptz,
  check_in_method text,
  distance_from_institution_meters numeric,
  location_accuracy_meters numeric
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor public.profiles%rowtype;
begin
  select p.* into v_actor
  from public.profiles p
  where p.id = (select auth.uid())
    and p.is_active = true
    and p.approval_status = 'approved'
    and p.role = 'instructor'
    and p.organisation_id is not null;

  if not found then
    raise exception 'An active, approved Instructor account is required.'
      using errcode = '42501';
  end if;

  return query
  select r.id, r.attendance_date, r.check_in_at, r.check_in_method,
         r.distance_from_institution_meters, r.location_accuracy_meters
  from public.staff_attendance_records r
  where r.organisation_id = v_actor.organisation_id
    and r.staff_profile_id = v_actor.id
  order by r.attendance_date desc, r.check_in_at desc
  limit greatest(1, least(coalesce(p_limit, 60), 100));
end;
$function$;

create or replace function public.list_my_staff_attendance_history(p_limit integer default 60)
returns table (
  attendance_record_id uuid,
  attendance_date date,
  check_in_at timestamptz,
  check_in_method text,
  distance_from_institution_meters numeric,
  location_accuracy_meters numeric
)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.list_my_staff_attendance_history(p_limit);
$function$;

create or replace function private.staff_self_check_in(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters numeric
)
returns table (
  attendance_record_id uuid,
  attendance_date date,
  check_in_at timestamptz,
  distance_from_institution_meters numeric,
  allowed_radius_meters smallint
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor public.profiles%rowtype;
  v_org public.organisations%rowtype;
  v_location public.organisation_staff_attendance_locations%rowtype;
  v_attendance_date date;
  v_a double precision;
  v_distance double precision;
  v_record public.staff_attendance_records%rowtype;
begin
  select p.* into v_actor
  from public.profiles p
  where p.id = (select auth.uid())
    and p.is_active = true
    and p.approval_status = 'approved'
    and p.role = 'instructor'
    and p.organisation_id is not null;

  if not found then
    raise exception 'An active, approved Instructor account is required to check in.'
      using errcode = '42501';
  end if;

  select o.* into v_org
  from public.organisations o
  where o.id = v_actor.organisation_id and o.is_active = true;

  if not found then
    raise exception 'The institution is not active.'
      using errcode = '55000';
  end if;

  select l.* into v_location
  from public.organisation_staff_attendance_locations l
  where l.organisation_id = v_org.id and l.is_active = true;

  if not found then
    raise exception 'The institution attendance location has not been configured. Contact the Super Admin.'
      using errcode = '55000';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude < -90 or p_latitude > 90
     or p_longitude < -180 or p_longitude > 180 then
    raise exception 'Your device did not provide a valid location. Enable location services and try again.'
      using errcode = '22023';
  end if;

  if p_accuracy_meters is null or p_accuracy_meters < 0 or p_accuracy_meters > 150 then
    raise exception 'Your location reading is not accurate enough. Move to an open area and try again.'
      using errcode = '22023';
  end if;

  v_a :=
    pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude - v_location.latitude::double precision) / 2), 2)
    + pg_catalog.cos(pg_catalog.radians(v_location.latitude::double precision))
    * pg_catalog.cos(pg_catalog.radians(p_latitude))
    * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude - v_location.longitude::double precision) / 2), 2);

  v_distance := 6371000 * 2 * pg_catalog.asin(pg_catalog.sqrt(pg_catalog.least(1, pg_catalog.greatest(0, v_a))));

  if v_distance > v_location.radius_meters then
    raise exception 'You are outside the institution attendance area. Physical staff check-in is only available on the institution premises.'
      using errcode = '42501';
  end if;

  v_attendance_date := (pg_catalog.now() at time zone v_org.timezone)::date;

  insert into public.staff_attendance_records (
    organisation_id, staff_profile_id, attendance_date, check_in_at,
    check_in_method, location_accuracy_meters,
    distance_from_institution_meters, allowed_radius_meters
  )
  values (
    v_org.id, v_actor.id, v_attendance_date, pg_catalog.now(),
    'location_self_check_in', p_accuracy_meters,
    pg_catalog.round(v_distance::numeric, 2), v_location.radius_meters
  )
  on conflict (organisation_id, staff_profile_id, attendance_date) do nothing
  returning * into v_record;

  if not found then
    raise exception 'Your attendance has already been checked in for today.'
      using errcode = '23505';
  end if;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  values (
    v_org.id, v_actor.id, 'instructor', 'staff_attendance.checked_in',
    'attendance', v_record.id, 'success',
    'Staff member completed their own location-verified physical check-in.',
    pg_catalog.jsonb_build_object(
      'method', 'location_self_check_in',
      'distance_meters', pg_catalog.round(v_distance::numeric, 2),
      'accuracy_meters', p_accuracy_meters,
      'allowed_radius_meters', v_location.radius_meters
    )
  );

  return query
  select v_record.id, v_record.attendance_date, v_record.check_in_at,
         v_record.distance_from_institution_meters, v_record.allowed_radius_meters;
end;
$function$;

create or replace function public.staff_self_check_in(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters numeric
)
returns table (
  attendance_record_id uuid,
  attendance_date date,
  check_in_at timestamptz,
  distance_from_institution_meters numeric,
  allowed_radius_meters smallint
)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.staff_self_check_in(
    p_latitude, p_longitude, p_accuracy_meters
  );
$function$;

revoke all on function private.get_organisation_staff_attendance_location_settings() from public, anon, authenticated;
revoke all on function public.get_organisation_staff_attendance_location_settings() from public, anon;
grant execute on function private.get_organisation_staff_attendance_location_settings() to authenticated;
grant execute on function public.get_organisation_staff_attendance_location_settings() to authenticated;

revoke all on function private.update_organisation_staff_attendance_location_settings(numeric, numeric, smallint) from public, anon, authenticated;
revoke all on function public.update_organisation_staff_attendance_location_settings(numeric, numeric, smallint) from public, anon;
grant execute on function private.update_organisation_staff_attendance_location_settings(numeric, numeric, smallint) to authenticated;
grant execute on function public.update_organisation_staff_attendance_location_settings(numeric, numeric, smallint) to authenticated;

revoke all on function private.get_my_staff_attendance_status() from public, anon, authenticated;
revoke all on function public.get_my_staff_attendance_status() from public, anon;
grant execute on function private.get_my_staff_attendance_status() to authenticated;
grant execute on function public.get_my_staff_attendance_status() to authenticated;

revoke all on function private.list_my_staff_attendance_history(integer) from public, anon, authenticated;
revoke all on function public.list_my_staff_attendance_history(integer) from public, anon;
grant execute on function private.list_my_staff_attendance_history(integer) to authenticated;
grant execute on function public.list_my_staff_attendance_history(integer) to authenticated;

revoke all on function private.staff_self_check_in(double precision, double precision, numeric) from public, anon, authenticated;
revoke all on function public.staff_self_check_in(double precision, double precision, numeric) from public, anon;
grant execute on function private.staff_self_check_in(double precision, double precision, numeric) to authenticated;
grant execute on function public.staff_self_check_in(double precision, double precision, numeric) to authenticated;

notify pgrst, 'reload schema';
