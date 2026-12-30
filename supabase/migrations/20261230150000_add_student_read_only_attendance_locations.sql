create or replace function public.list_student_attendance_locations()
returns table (
  name text,
  address text,
  latitude numeric,
  longitude numeric,
  radius_meters smallint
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
    and p.role = 'student'
    and p.organisation_id is not null;

  if not found then
    raise exception 'Only an active, approved student can view student attendance locations.'
      using errcode = '42501';
  end if;

  return query
  select l.name, l.address, l.latitude, l.longitude, l.radius_meters
  from public.organisation_staff_attendance_locations l
  where l.organisation_id = v_actor.organisation_id
    and l.is_active = true
    and l.supports_student_attendance = true
    and l.latitude is not null
    and l.longitude is not null
  order by lower(l.name), l.created_at;
end;
$function$;

revoke all on function public.list_student_attendance_locations() from public, anon;
grant execute on function public.list_student_attendance_locations() to authenticated;
