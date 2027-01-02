-- Secure, read-only Super Admin access to the institutional audit log.
-- Expose only the columns needed by the audit workspace; RLS remains the row boundary.

alter table public.audit_logs enable row level security;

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
  )
);

revoke all on table public.audit_logs from anon, authenticated;
grant select (
  id,
  actor_profile_id,
  actor_role,
  action,
  entity_type,
  outcome,
  created_at
) on table public.audit_logs to authenticated;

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
begin
  if (select auth.uid()) is null then
    raise exception 'A signed-in Super Admin session is required.'
      using errcode = '42501';
  end if;

  if p_from_date is not null and p_through_date is not null and p_from_date > p_through_date then
    raise exception 'The start date must be on or before the end date.'
      using errcode = '22023';
  end if;

  return query
  select
    a.id,
    a.created_at,
    coalesce(actor.full_name, case when a.actor_profile_id is null then 'System automation' else 'Unavailable account' end),
    a.actor_role,
    a.action,
    a.entity_type,
    a.outcome,
    count(*) over()::bigint
  from public.audit_logs as a
  left join public.profiles as actor
    on actor.id = a.actor_profile_id
  where (p_from_date is null or a.created_at >= p_from_date::timestamptz)
    and (p_through_date is null or a.created_at < (p_through_date + 1)::timestamptz)
    and (
      nullif(pg_catalog.btrim(p_search), '') is null
      or concat_ws(' ',
        actor.full_name,
        a.actor_role,
        a.action,
        a.entity_type,
        a.outcome,
        a.actor_profile_id::text
      ) ilike '%' || pg_catalog.btrim(p_search) || '%'
    )
  order by a.created_at desc, a.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

revoke all on function public.list_audit_log_workspace(text, date, date, integer, integer) from public, anon;
grant execute on function public.list_audit_log_workspace(text, date, date, integer, integer) to authenticated;
