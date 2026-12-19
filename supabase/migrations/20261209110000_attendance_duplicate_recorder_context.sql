-- Cross-actor duplicate attendance feedback.
-- Keep one attendance row per student/session and expose the original recorder
-- from the append-only audit trail for clear duplicate notices.

drop function if exists public.list_attendance_session_roster(uuid);

create function public.list_attendance_session_roster(p_session_id uuid)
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
  finalized_at timestamptz,
  recorded_by_name text,
  recorded_by_role text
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
         ar.check_in_method, ar.correction_reason, ar.finalized_at,
         coalesce(auditor.full_name, checker.full_name),
         coalesce(first_event.actor_role, checker.role)
  from public.batch_enrolments e
  join public.student_profiles sp on sp.profile_id=e.student_profile_id
    and sp.organisation_id=e.organisation_id and sp.status='active'
  join public.profiles p on p.id=sp.profile_id
    and p.is_active=true and p.approval_status='approved'
  left join public.attendance_records ar on ar.session_id=v_session.id
    and ar.student_profile_id=sp.profile_id
  left join lateral (
    select al.actor_profile_id, al.actor_role
    from public.attendance_audit_logs al
    where al.attendance_record_id=ar.id
    order by al.created_at asc, al.id asc
    limit 1
  ) first_event on true
  left join public.profiles auditor on auditor.id=first_event.actor_profile_id
  left join public.profiles checker on checker.id=ar.checked_in_by
  where e.organisation_id=v_session.organisation_id
    and e.batch_id=v_session.batch_id
    and e.status='active'
    and e.starts_on<=v_session.session_date
    and (e.ends_on is null or e.ends_on>=v_session.session_date)
  order by p.full_name, sp.student_number;
end;
$function$;

revoke all on function public.list_attendance_session_roster(uuid) from public, anon;
grant execute on function public.list_attendance_session_roster(uuid) to authenticated;
