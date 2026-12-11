-- Fix the Section label projection to use the existing training_batches.display_name.
create or replace function public.list_attendance_session_options()
returns table (
  session_id uuid, batch_id uuid, session_date date, starts_at timestamptz,
  ends_at timestamptz, status text, attendance_finalized_at timestamptz,
  course_code text, course_title text, section_name text, instructor_name text
)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_role text;
begin
  select p.role into v_role from public.profiles p
  where p.id=v_actor_id and p.is_active=true;
  if v_actor_id is null or v_role not in ('admin','super_admin','instructor') then
    raise exception 'An active Admin, Super Admin or Instructor account is required.' using errcode='42501';
  end if;
  return query
  select s.id,s.batch_id,s.session_date,s.starts_at,s.ends_at,s.status,
         s.attendance_finalized_at,c.code,c.title,b.display_name,ip.full_name
  from public.batch_sessions s
  join public.training_batches b on b.id=s.batch_id and b.organisation_id=s.organisation_id
  join public.courses c on c.id=b.course_id and c.organisation_id=b.organisation_id
  left join public.batch_timetables t on t.id=s.timetable_id and t.organisation_id=s.organisation_id
  left join public.profiles ip on ip.id=t.instructor_profile_id
  where (v_role='super_admin'
    or (v_role='admin' and exists(select 1 from public.profiles ap where ap.id=v_actor_id and ap.organisation_id=s.organisation_id))
    or (v_role='instructor' and private.can_manage_batch_attendance(s.organisation_id,s.batch_id)))
  order by s.session_date desc,s.starts_at desc;
end;
$function$;
