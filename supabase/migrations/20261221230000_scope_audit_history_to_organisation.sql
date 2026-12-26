-- Keep both audit workspaces inside the signed-in Super Admin's organisation.
-- Existing audit rows are preserved; this changes read scope only.

drop policy if exists audit_logs_super_admin_read on public.audit_logs;
create policy audit_logs_super_admin_read
on public.audit_logs
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles as actor
    where actor.id = (select auth.uid())
      and actor.role = 'super_admin'
      and actor.is_active = true
      and actor.organisation_id = audit_logs.organisation_id
  )
);

drop policy if exists attendance_audit_read_scoped on public.attendance_audit_logs;
create policy attendance_audit_read_scoped
on public.attendance_audit_logs
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles as actor
    where actor.id = (select auth.uid())
      and actor.is_active = true
      and (
        (actor.role = 'super_admin' and actor.organisation_id = attendance_audit_logs.organisation_id)
        or (actor.role = 'admin' and actor.organisation_id = attendance_audit_logs.organisation_id)
        or (actor.role = 'instructor' and private.can_manage_batch_attendance(attendance_audit_logs.organisation_id, attendance_audit_logs.batch_id))
        or (actor.role = 'student' and actor.id = attendance_audit_logs.student_profile_id)
      )
  )
);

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
declare
  v_actor_id uuid := (select auth.uid());
  v_organisation_id uuid;
begin
  select p.organisation_id into v_organisation_id
  from public.profiles p
  where p.id = v_actor_id
    and p.is_active = true
    and p.role = 'super_admin';

  if v_actor_id is null or v_organisation_id is null then
    raise exception 'Only an active Super Admin with an organisation can view attendance audit history.'
      using errcode = '42501';
  end if;

  if p_from_date is not null and p_through_date is not null and p_from_date > p_through_date then
    raise exception 'The start date must be on or before the end date.' using errcode = '22023';
  end if;

  return query
  select
    a.id, a.created_at, a.action, a.method, a.actor_profile_id,
    coalesce(actor.full_name, case when a.actor_profile_id is null then 'System automation' else 'Unavailable account' end),
    a.actor_role, a.student_profile_id, coalesce(student.full_name, 'Unavailable student'),
    sp.student_number, c.code, c.title, b.display_name, s.session_date,
    a.previous_status, a.new_status, a.reason, count(*) over()::bigint
  from public.attendance_audit_logs a
  join public.batch_sessions s on s.id = a.session_id and s.organisation_id = a.organisation_id
  join public.training_batches b on b.id = a.batch_id and b.organisation_id = a.organisation_id
  join public.courses c on c.id = b.course_id and c.organisation_id = a.organisation_id
  left join public.student_profiles sp on sp.profile_id = a.student_profile_id and sp.organisation_id = a.organisation_id
  left join public.profiles student on student.id = a.student_profile_id
  left join public.profiles actor on actor.id = a.actor_profile_id
  where a.organisation_id = v_organisation_id
    and (p_from_date is null or a.created_at >= p_from_date::timestamptz)
    and (p_through_date is null or a.created_at < (p_through_date + 1)::timestamptz)
    and (
      nullif(pg_catalog.btrim(p_search), '') is null
      or concat_ws(' ', student.full_name, sp.student_number, actor.full_name,
        c.code, c.title, b.display_name, a.action, a.method, a.reason)
        ilike '%' || pg_catalog.btrim(p_search) || '%'
    )
  order by a.created_at desc, a.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

create or replace function public.list_audit_log_workspace(
  p_search text default null,
  p_from_date date default null,
  p_through_date date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  audit_id uuid,
  created_at timestamptz,
  actor_name text,
  actor_role text,
  action text,
  entity_type text,
  outcome text,
  total_count bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_organisation_id uuid;
begin
  select p.organisation_id into v_organisation_id
  from public.profiles p
  where p.id = v_actor_id
    and p.role = 'super_admin'
    and p.is_active = true;

  if v_actor_id is null or v_organisation_id is null then
    raise exception 'Only an active Super Admin with an organisation can view audit logs.'
      using errcode = '42501';
  end if;

  if p_from_date is not null and p_through_date is not null and p_from_date > p_through_date then
    raise exception 'The start date must be on or before the end date.' using errcode = '22023';
  end if;

  return query
  select
    a.id, a.created_at,
    coalesce(actor.full_name, case when a.actor_profile_id is null then 'System automation' else 'Unavailable account' end),
    a.actor_role, a.action, a.entity_type, a.outcome, count(*) over()::bigint
  from public.audit_logs a
  left join public.profiles actor on actor.id = a.actor_profile_id
  where a.organisation_id = v_organisation_id
    and (p_from_date is null or a.created_at >= p_from_date::timestamptz)
    and (p_through_date is null or a.created_at < (p_through_date + 1)::timestamptz)
    and (
      nullif(pg_catalog.btrim(p_search), '') is null
      or concat_ws(' ', actor.full_name, a.actor_role, a.action,
        a.entity_type, a.outcome, a.actor_profile_id::text)
        ilike '%' || pg_catalog.btrim(p_search) || '%'
    )
  order by a.created_at desc, a.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

revoke all on function public.list_attendance_audit_history(text,date,date,integer,integer) from public, anon;
grant execute on function public.list_attendance_audit_history(text,date,date,integer,integer) to authenticated;
revoke all on function public.list_audit_log_workspace(text,date,date,integer,integer) from public, anon;
grant execute on function public.list_audit_log_workspace(text,date,date,integer,integer) to authenticated;
