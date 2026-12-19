-- Attendance workspace: staff session roster and auditable manual attendance.
-- Existing attendance tables and QR flows are reused; no duplicate records table.

create or replace function public.list_attendance_session_options()
returns table (
  session_id uuid,
  batch_id uuid,
  session_date date,
  starts_at timestamptz,
  ends_at timestamptz,
  status text,
  attendance_finalized_at timestamptz,
  course_code text,
  course_title text,
  section_name text,
  instructor_name text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_role text;
begin
  select p.role into v_role
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_id is null or v_role not in ('admin','super_admin','instructor') then
    raise exception 'An active Admin, Super Admin or Instructor account is required.' using errcode='42501';
  end if;

  return query
  select s.id, s.batch_id, s.session_date, s.starts_at, s.ends_at,
         s.status, s.attendance_finalized_at,
         c.code, c.title, b.name, ip.full_name
  from public.batch_sessions s
  join public.training_batches b on b.id=s.batch_id and b.organisation_id=s.organisation_id
  join public.courses c on c.id=b.course_id and c.organisation_id=b.organisation_id
  left join public.batch_timetables t on t.id=s.timetable_id and t.organisation_id=s.organisation_id
  left join public.profiles ip on ip.id=t.instructor_profile_id
  where
    (v_role='super_admin'
      or (v_role='admin' and exists (
        select 1 from public.profiles ap
        where ap.id=v_actor_id and ap.organisation_id=s.organisation_id
      ))
      or (v_role='instructor' and private.can_manage_batch_attendance(s.organisation_id,s.batch_id)))
  order by s.session_date desc, s.starts_at desc;
end;
$function$;

create or replace function public.list_attendance_session_roster(p_session_id uuid)
returns table (
  student_profile_id uuid,
  student_number text,
  full_name text,
  attendance_record_id uuid,
  attendance_status text,
  check_in_at timestamptz,
  check_out_at timestamptz,
  check_in_method text,
  correction_reason text,
  finalized_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_session public.batch_sessions%rowtype;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode='28000';
  end if;

  select * into v_session from public.batch_sessions where id=p_session_id;
  if not found then
    raise exception 'Class session not found.' using errcode='P0002';
  end if;
  if not private.can_manage_batch_attendance(v_session.organisation_id,v_session.batch_id) then
    raise exception 'You are not authorised to view this session roster.' using errcode='42501';
  end if;

  return query
  select sp.profile_id, sp.student_number, p.full_name, ar.id,
         ar.attendance_status, ar.check_in_at, ar.check_out_at,
         ar.check_in_method, ar.correction_reason, ar.finalized_at
  from public.batch_enrolments e
  join public.student_profiles sp on sp.profile_id=e.student_profile_id
    and sp.organisation_id=e.organisation_id and sp.status='active'
  join public.profiles p on p.id=sp.profile_id
    and p.is_active=true and p.approval_status='approved'
  left join public.attendance_records ar on ar.session_id=v_session.id
    and ar.student_profile_id=sp.profile_id
  where e.organisation_id=v_session.organisation_id
    and e.batch_id=v_session.batch_id
    and e.status='active'
    and e.starts_on<=v_session.session_date
    and (e.ends_on is null or e.ends_on>=v_session.session_date)
  order by p.full_name, sp.student_number;
end;
$function$;

create or replace function public.record_manual_attendance(
  p_session_id uuid,
  p_student_profile_id uuid,
  p_status text,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role text;
  v_session public.batch_sessions%rowtype;
  v_record public.attendance_records%rowtype;
  v_reason text := nullif(pg_catalog.btrim(p_reason),'');
  v_record_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode='28000';
  end if;
  if p_status not in ('present','late','absent','excused') then
    raise exception 'Choose a valid attendance status.' using errcode='22023';
  end if;

  select p.role into v_actor_role from public.profiles p
  where p.id=v_actor_id and p.is_active=true;
  if v_actor_role not in ('admin','super_admin','instructor') then
    raise exception 'Only authorised staff can record attendance.' using errcode='42501';
  end if;

  select * into v_session from public.batch_sessions
  where id=p_session_id for update;
  if not found then
    raise exception 'Class session not found.' using errcode='P0002';
  end if;
  if v_session.status not in ('open','closed','finalized')
     or v_session.attendance_finalized_at is not null then
    raise exception 'Attendance can only be recorded before it is finalised for an open or closed session.' using errcode='55000';
  end if;
  if not private.can_manage_batch_attendance(v_session.organisation_id,v_session.batch_id) then
    raise exception 'You are not authorised to manage this Section.' using errcode='42501';
  end if;
  if not exists (
    select 1 from public.batch_enrolments e
    join public.student_profiles sp on sp.profile_id=e.student_profile_id
      and sp.organisation_id=e.organisation_id and sp.status='active'
    join public.profiles p on p.id=sp.profile_id
      and p.is_active=true and p.approval_status='approved'
    where e.organisation_id=v_session.organisation_id
      and e.batch_id=v_session.batch_id
      and e.student_profile_id=p_student_profile_id
      and e.status='active'
      and e.starts_on<=v_session.session_date
      and (e.ends_on is null or e.ends_on>=v_session.session_date)
  ) then
    raise exception 'This student is not actively enrolled in the selected Section for this session.' using errcode='42501';
  end if;

  select * into v_record from public.attendance_records
  where session_id=p_session_id and student_profile_id=p_student_profile_id
  for update;

  if found then
    if v_record.finalized_at is not null and v_actor_role <> 'super_admin' then
      raise exception 'Only Super Admin can override finalised attendance.' using errcode='55000';
    end if;
    if v_reason is null then
      raise exception 'Provide a reason when changing an existing attendance record.' using errcode='22023';
    end if;
    update public.attendance_records
    set attendance_status=p_status,
        correction_reason=v_reason,
        corrected_by=v_actor_id,
        corrected_at=pg_catalog.now()
    where id=v_record.id
    returning id into v_record_id;
  else
    insert into public.attendance_records (
      organisation_id,session_id,batch_id,student_profile_id,
      attendance_status,check_in_at,check_in_method,checked_in_by
    ) values (
      v_session.organisation_id,v_session.id,v_session.batch_id,p_student_profile_id,
      p_status,
      case when p_status in ('present','late') then pg_catalog.now() else null end,
      case when p_status in ('present','late') then 'manual' else null end,
      case when p_status in ('present','late') then v_actor_id else null end
    ) returning id into v_record_id;
  end if;

  insert into public.attendance_audit_logs (
    organisation_id,attendance_record_id,session_id,batch_id,
    student_profile_id,actor_profile_id,actor_role,action,method,reason,
    previous_status,new_status
  ) values (
    v_session.organisation_id,v_record_id,v_session.id,v_session.batch_id,
    p_student_profile_id,v_actor_id,v_actor_role,'manual_mark','manual',
    v_reason,case when v_record.id is null then null else v_record.attendance_status end,p_status
  );

  return v_record_id;
end;
$function$;

revoke all on function public.list_attendance_session_options() from public, anon;
revoke all on function public.list_attendance_session_roster(uuid) from public, anon;
revoke all on function public.record_manual_attendance(uuid,uuid,text,text) from public, anon;
grant execute on function public.list_attendance_session_options() to authenticated;
grant execute on function public.list_attendance_session_roster(uuid) to authenticated;
grant execute on function public.record_manual_attendance(uuid,uuid,text,text) to authenticated;
