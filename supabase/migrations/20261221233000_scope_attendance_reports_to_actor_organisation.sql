create or replace function public.list_attendance_report_rows(
  p_from_date date,
  p_through_date date,
  p_batch_id uuid default null,
  p_course_id uuid default null,
  p_student_search text default null
)
returns table(
  attendance_record_id uuid,
  session_id uuid,
  session_date date,
  session_status text,
  course_id uuid,
  course_code text,
  course_title text,
  programme_name text,
  batch_id uuid,
  section_name text,
  student_profile_id uuid,
  student_number text,
  student_name text,
  attendance_status text,
  check_in_at timestamptz,
  check_in_method text,
  recorded_by_name text,
  finalized_at timestamptz
)
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_role text;
  v_organisation_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode='28000';
  end if;

  select p.role,p.organisation_id into v_role,v_organisation_id
  from public.profiles p
  where p.id=v_actor_id and p.is_active=true;

  if v_role not in ('admin','super_admin','instructor') or v_organisation_id is null then
    raise exception 'You are not authorised to view attendance reports.' using errcode='42501';
  end if;

  if p_from_date is null or p_through_date is null
     or p_from_date>p_through_date
     or p_through_date-p_from_date>365 then
    raise exception 'Choose a valid date range of no more than 366 days.' using errcode='22023';
  end if;

  return query
  select
    ar.id,bs.id,bs.session_date,bs.status,c.id,c.code,c.title,pr.name,
    tb.id,tb.display_name,sp.profile_id,sp.student_number,student.full_name,
    ar.attendance_status,ar.check_in_at,ar.check_in_method,recorder.full_name,ar.finalized_at
  from public.attendance_records ar
  join public.batch_sessions bs on bs.id=ar.session_id
  join public.training_batches tb on tb.id=bs.batch_id
  join public.courses c on c.id=tb.course_id
  left join public.programmes pr on pr.id=c.programme_id
  join public.student_profiles sp on sp.profile_id=ar.student_profile_id
  join public.profiles student on student.id=sp.profile_id
  left join public.profiles recorder on recorder.id=ar.checked_in_by
  where bs.organisation_id=v_organisation_id
    and tb.organisation_id=v_organisation_id
    and c.organisation_id=v_organisation_id
    and sp.organisation_id=v_organisation_id
    and bs.session_date between p_from_date and p_through_date
    and (p_batch_id is null or tb.id=p_batch_id)
    and (p_course_id is null or c.id=p_course_id)
    and (
      nullif(pg_catalog.btrim(p_student_search),'') is null
      or student.full_name ilike '%'||pg_catalog.btrim(p_student_search)||'%'
      or sp.student_number ilike '%'||pg_catalog.btrim(p_student_search)||'%'
    )
    and private.can_manage_batch_attendance(bs.organisation_id,bs.batch_id)
  order by bs.session_date desc,c.title,tb.display_name,student.full_name
  limit 5000;
end;
$function$;

revoke all on function public.list_attendance_report_rows(date,date,uuid,uuid,text) from public,anon;
grant execute on function public.list_attendance_report_rows(date,date,uuid,uuid,text) to authenticated;
