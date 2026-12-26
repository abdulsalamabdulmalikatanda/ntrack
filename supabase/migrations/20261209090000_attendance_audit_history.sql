-- Read-only Super Admin view of the existing append-only attendance audit trail.
create or replace function public.list_attendance_audit_history(
  p_search text default null,
  p_from_date date default null,
  p_through_date date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  audit_id uuid,
  created_at timestamptz,
  action text,
  method text,
  actor_profile_id uuid,
  actor_name text,
  actor_role text,
  student_profile_id uuid,
  student_name text,
  student_number text,
  course_code text,
  course_title text,
  section_name text,
  session_date date,
  previous_status text,
  new_status text,
  reason text,
  total_count bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true and p.role = 'super_admin'
  ) then
    raise exception 'Only an active Super Admin can view institution-wide attendance audit history.'
      using errcode = '42501';
  end if;
  if p_from_date is not null and p_through_date is not null and p_from_date > p_through_date then
    raise exception 'The start date must be on or before the end date.' using errcode = '22023';
  end if;
  return query
  select a.id, a.created_at, a.action, a.method, a.actor_profile_id,
    coalesce(actor.full_name, case when a.actor_profile_id is null then 'System automation' else 'Unavailable account' end),
    a.actor_role, a.student_profile_id, coalesce(student.full_name, 'Unavailable student'),
    sp.student_number, c.code, c.title, b.display_name, s.session_date,
    a.previous_status, a.new_status, a.reason, count(*) over()::bigint
  from public.attendance_audit_logs a
  join public.batch_sessions s on s.id=a.session_id and s.organisation_id=a.organisation_id
  join public.training_batches b on b.id=a.batch_id and b.organisation_id=a.organisation_id
  join public.courses c on c.id=b.course_id and c.organisation_id=b.organisation_id
  left join public.student_profiles sp on sp.profile_id=a.student_profile_id and sp.organisation_id=a.organisation_id
  left join public.profiles student on student.id=a.student_profile_id
  left join public.profiles actor on actor.id=a.actor_profile_id
  where (p_from_date is null or a.created_at >= p_from_date::timestamptz)
    and (p_through_date is null or a.created_at < (p_through_date + 1)::timestamptz)
    and (nullif(pg_catalog.btrim(p_search), '') is null or concat_ws(' ',
      student.full_name, sp.student_number, actor.full_name, c.code, c.title,
      b.display_name, a.action, a.method, a.reason
    ) ilike '%' || pg_catalog.btrim(p_search) || '%')
  order by a.created_at desc, a.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

revoke all on function public.list_attendance_audit_history(text,date,date,integer,integer) from public, anon;
grant execute on function public.list_attendance_audit_history(text,date,date,integer,integer) to authenticated;