create or replace function public.list_my_attendance_history(
  p_from_date date,p_through_date date,p_status text default null,p_student_search text default null
)
returns table(
  attendance_record_id uuid,session_id uuid,session_date date,session_starts_at timestamptz,session_ends_at timestamptz,
  session_status text,course_code text,course_title text,section_name text,student_profile_id uuid,
  student_number text,student_name text,attendance_status text,check_in_at timestamptz,check_in_method text,
  check_out_at timestamptz,check_out_method text,recorded_by_name text,finalized_at timestamptz,correction_reason text,timezone text
)
language plpgsql security definer set search_path=''
as $function$
declare v_actor uuid := (select auth.uid()); v_role text;
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('student','instructor') then raise exception 'Only active students and instructors can view attendance history.' using errcode='42501'; end if;
  if p_from_date is null or p_through_date is null or p_from_date>p_through_date or p_through_date-p_from_date>365 then
    raise exception 'Choose a valid attendance history range of no more than 366 days.' using errcode='22023';
  end if;
  if p_status is not null and p_status not in ('present','late','absent','excused') then raise exception 'Invalid attendance status filter.' using errcode='22023'; end if;
  return query select ar.id,bs.id,bs.session_date,bs.starts_at,bs.ends_at,bs.status,c.code,c.title,tb.display_name,
    sp.profile_id,sp.student_number,student.full_name,ar.attendance_status,ar.check_in_at,ar.check_in_method,
    ar.check_out_at,ar.check_out_method,recorder.full_name,ar.finalized_at,ar.correction_reason,o.timezone
  from public.attendance_records ar join public.batch_sessions bs on bs.id=ar.session_id
  join public.training_batches tb on tb.id=bs.batch_id and tb.organisation_id=bs.organisation_id
  join public.courses c on c.id=tb.course_id and c.organisation_id=bs.organisation_id
  join public.student_profiles sp on sp.profile_id=ar.student_profile_id
  join public.profiles student on student.id=sp.profile_id
  join public.organisations o on o.id=bs.organisation_id
  left join public.profiles recorder on recorder.id=ar.checked_in_by
  where bs.session_date between p_from_date and p_through_date and bs.status<>'cancelled'
    and (p_status is null or ar.attendance_status=p_status)
    and ((v_role='student' and ar.student_profile_id=v_actor)
      or (v_role='instructor' and private.can_manage_batch_attendance(bs.organisation_id,bs.batch_id)))
    and (v_role='student' or nullif(pg_catalog.btrim(p_student_search),'') is null
      or student.full_name ilike '%'||pg_catalog.btrim(p_student_search)||'%'
      or sp.student_number ilike '%'||pg_catalog.btrim(p_student_search)||'%')
  order by bs.session_date desc,bs.starts_at desc,student.full_name limit 2000;
end;
$function$;
revoke all on function public.list_my_attendance_history(date,date,text,text) from public,anon;
grant execute on function public.list_my_attendance_history(date,date,text,text) to authenticated;