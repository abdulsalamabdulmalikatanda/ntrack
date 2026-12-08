-- Allow an audited Super Admin override after session attendance finalisation.
-- Admins and Instructors remain blocked once the session is finalised.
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
  select * into v_session from public.batch_sessions where id=p_session_id for update;
  if not found then
    raise exception 'Class session not found.' using errcode='P0002';
  end if;
  if v_session.status not in ('open','closed','finalized') then
    raise exception 'Attendance can only be recorded for an open or closed session.' using errcode='55000';
  end if;
  if v_session.attendance_finalized_at is not null and v_actor_role <> 'super_admin' then
    raise exception 'Only Super Admin can override finalised attendance.' using errcode='55000';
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
  where session_id=p_session_id and student_profile_id=p_student_profile_id for update;
  if found then
    if v_record.finalized_at is not null and v_actor_role <> 'super_admin' then
      raise exception 'Only Super Admin can override finalised attendance.' using errcode='55000';
    end if;
    if v_reason is null then
      raise exception 'Provide a reason when changing an existing attendance record.' using errcode='22023';
    end if;
    update public.attendance_records
    set attendance_status=p_status, correction_reason=v_reason,
        corrected_by=v_actor_id, corrected_at=pg_catalog.now()
    where id=v_record.id returning id into v_record_id;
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
