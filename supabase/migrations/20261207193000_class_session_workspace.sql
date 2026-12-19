alter table public.audit_logs
  drop constraint if exists audit_logs_entity_type_check;

alter table public.audit_logs
  add constraint audit_logs_entity_type_check
  check (entity_type = any (array[
    'account_invitation',
    'profile',
    'student_registration',
    'academic_period',
    'programme',
    'course',
    'batch',
    'instructor_assignment',
    'student_enrolment',
    'timetable',
    'class_session',
    'attendance',
    'certificate',
    'device'
  ]::text[]));

create or replace function public.list_class_session_workspace(
  p_from_date date default null,
  p_through_date date default null
)
returns table (
  session_id uuid,
  organisation_id uuid,
  timetable_id uuid,
  batch_id uuid,
  session_date date,
  starts_at timestamptz,
  ends_at timestamptz,
  closeout_due_at timestamptz,
  status text,
  opened_at timestamptz,
  closed_at timestamptz,
  finalized_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  attendance_finalized_at timestamptz,
  attendance_finalized_by uuid,
  section_code text,
  section_name text,
  course_code text,
  course_title text,
  timetable_title text,
  instructor_profile_id uuid,
  instructor_name text,
  delivery_mode text,
  room text,
  meeting_url text,
  enrolled_count bigint,
  present_count bigint,
  late_count bigint,
  absent_count bigint,
  excused_count bigint
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_actor_role text;
  v_actor_org uuid;
begin
  select p.role, p.organisation_id
    into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = (select auth.uid())
    and p.is_active = true;

  if v_actor_role is null or v_actor_role not in ('admin', 'super_admin') then
    raise exception 'Only Admin or Super Admin can view the institution session workspace.'
      using errcode = '42501';
  end if;

  if v_actor_role = 'admin' and v_actor_org is null then
    raise exception 'Your Admin account is not linked to an organisation.'
      using errcode = '42501';
  end if;

  if p_from_date is not null and p_through_date is not null
     and p_through_date < p_from_date then
    raise exception 'The session date range is invalid.'
      using errcode = '22023';
  end if;

  return query
  select
    s.id,
    s.organisation_id,
    s.timetable_id,
    s.batch_id,
    s.session_date,
    s.starts_at,
    s.ends_at,
    s.closeout_due_at,
    s.status,
    s.opened_at,
    s.closed_at,
    s.finalized_at,
    s.cancelled_at,
    s.cancellation_reason,
    s.attendance_finalized_at,
    s.attendance_finalized_by,
    b.batch_code,
    coalesce(b.display_name, b.batch_code),
    c.code,
    c.title,
    t.title,
    t.instructor_profile_id,
    ip.full_name,
    t.delivery_mode,
    t.room,
    t.meeting_url,
    coalesce(en.enrolled_count, 0),
    coalesce(att.present_count, 0),
    coalesce(att.late_count, 0),
    coalesce(att.absent_count, 0),
    coalesce(att.excused_count, 0)
  from public.batch_sessions s
  join public.training_batches b
    on b.id = s.batch_id and b.organisation_id = s.organisation_id
  join public.courses c
    on c.id = b.course_id and c.organisation_id = s.organisation_id
  join public.batch_timetables t
    on t.id = s.timetable_id and t.organisation_id = s.organisation_id
  left join public.profiles ip
    on ip.id = t.instructor_profile_id
   and ip.organisation_id = s.organisation_id
  left join lateral (
    select count(*)::bigint as enrolled_count
    from public.batch_enrolments e
    where e.organisation_id = s.organisation_id
      and e.batch_id = s.batch_id
      and e.status = 'active'
      and e.starts_on <= s.session_date
      and (e.ends_on is null or e.ends_on >= s.session_date)
  ) en on true
  left join lateral (
    select
      count(*) filter (where ar.attendance_status = 'present')::bigint as present_count,
      count(*) filter (where ar.attendance_status = 'late')::bigint as late_count,
      count(*) filter (where ar.attendance_status = 'absent')::bigint as absent_count,
      count(*) filter (where ar.attendance_status = 'excused')::bigint as excused_count
    from public.attendance_records ar
    where ar.organisation_id = s.organisation_id
      and ar.session_id = s.id
  ) att on true
  where (v_actor_role = 'super_admin' or s.organisation_id = v_actor_org)
    and (p_from_date is null or s.session_date >= p_from_date)
    and (p_through_date is null or s.session_date <= p_through_date)
  order by s.session_date desc, s.starts_at desc;
end;
$function$;

create or replace function private.cancel_batch_session(
  p_session_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_session public.batch_sessions%rowtype;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  if v_reason is null or pg_catalog.length(v_reason) > 1000 then
    raise exception 'Provide a cancellation reason of 1 to 1000 characters.'
      using errcode = '22023';
  end if;

  select p.role, p.organisation_id
    into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_role is null or v_actor_role not in ('admin', 'super_admin') then
    raise exception 'Only Admin or Super Admin can cancel a class session.'
      using errcode = '42501';
  end if;

  select s.*
    into v_session
  from public.batch_sessions s
  where s.id = p_session_id
  for update;

  if not found then
    raise exception 'Class session not found.' using errcode = 'P0002';
  end if;

  if v_actor_role = 'admin'
     and v_actor_org is distinct from v_session.organisation_id then
    raise exception 'Admins can cancel sessions only in their organisation.'
      using errcode = '42501';
  end if;

  if v_session.status not in ('scheduled', 'open', 'closed')
     or v_session.attendance_finalized_at is not null then
    raise exception 'Only sessions that have not been finalised can be cancelled.'
      using errcode = '55000';
  end if;

  update public.batch_sessions
  set status = 'cancelled',
      cancelled_at = pg_catalog.now(),
      cancellation_reason = v_reason
  where id = p_session_id;

  update public.qr_tokens
  set revoked_at = pg_catalog.now()
  where session_id = p_session_id
    and revoked_at is null;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  values (
    v_session.organisation_id, v_actor_id, v_actor_role,
    'class_session.cancelled', 'class_session', v_session.id,
    'success', v_reason,
    pg_catalog.jsonb_build_object(
      'previous_status', v_session.status,
      'session_date', v_session.session_date,
      'timetable_id', v_session.timetable_id,
      'batch_id', v_session.batch_id
    )
  );

  return v_session.id;
end;
$function$;

create or replace function public.cancel_batch_session(
  p_session_id uuid,
  p_reason text
)
returns uuid
language sql
security definer
set search_path to ''
as $function$
  select private.cancel_batch_session(p_session_id, p_reason);
$function$;

revoke all on function public.list_class_session_workspace(date, date)
  from public, anon;
grant execute on function public.list_class_session_workspace(date, date)
  to authenticated;

revoke all on function private.cancel_batch_session(uuid, text)
  from public, anon, authenticated;
grant execute on function private.cancel_batch_session(uuid, text)
  to postgres, service_role;

revoke all on function public.cancel_batch_session(uuid, text)
  from public, anon;
grant execute on function public.cancel_batch_session(uuid, text)
  to authenticated;
