-- 0014_academic_period_management
-- Super Admin-only academic period lifecycle management for OnTels Academy.

alter table public.audit_logs drop constraint audit_logs_entity_type_check;
alter table public.audit_logs add constraint audit_logs_entity_type_check
  check (entity_type = any (array[
    'account_invitation','profile','student_registration','academic_period','course',
    'batch','instructor_assignment','student_enrolment','timetable','attendance','certificate','device'
  ]));

drop policy if exists academic_periods_read_scoped on public.academic_periods;
create policy academic_periods_read_scoped
on public.academic_periods
for select
to authenticated
using (
  (organisation_id = (select private.current_organisation_id()))
  or (select private.is_active_super_admin())
);

create or replace function private.manage_academic_period(
  p_action text,
  p_period_id uuid default null,
  p_name text default null,
  p_code text default null,
  p_starts_on date default null,
  p_ends_on date default null,
  p_status text default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_org uuid;
  v_actor_role text;
  v_period public.academic_periods%rowtype;
  v_period_id uuid;
  v_next_status text;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  select p.role, p.organisation_id into v_actor_role, v_actor_org
  from public.profiles p where p.id = v_actor_id and p.is_active = true;

  if v_actor_role is distinct from 'super_admin' or v_actor_org is null then
    raise exception 'Only an active Super Admin can manage academic periods.' using errcode = '42501';
  end if;
  if p_action not in ('create','update','set_status') then
    raise exception 'Unsupported academic-period action.' using errcode = '22023';
  end if;

  if p_action = 'create' then
    if p_name is null or length(pg_catalog.btrim(p_name)) not between 2 and 120
       or p_code is null or p_code !~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$'
       or p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
      raise exception 'Enter a valid period name, code and date range.' using errcode = '22023';
    end if;
    insert into public.academic_periods (organisation_id,name,code,starts_on,ends_on,status)
    values (v_actor_org,pg_catalog.btrim(p_name),pg_catalog.btrim(p_code),p_starts_on,p_ends_on,'planned')
    returning id into v_period_id;
    insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
    values (v_actor_org,v_actor_id,v_actor_role,'academic_period.created','academic_period',v_period_id,
      pg_catalog.jsonb_build_object('name',pg_catalog.btrim(p_name),'code',pg_catalog.btrim(p_code)));
    return v_period_id;
  end if;

  select * into v_period from public.academic_periods
  where id = p_period_id and organisation_id = v_actor_org for update;
  if not found then raise exception 'Academic period not found.' using errcode = 'P0002'; end if;

  if p_action = 'update' then
    if v_period.status in ('completed','archived') then
      raise exception 'Completed or archived periods cannot be edited.' using errcode = '55000';
    end if;
    if p_name is null or length(pg_catalog.btrim(p_name)) not between 2 and 120
       or p_code is null or p_code !~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$'
       or p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
      raise exception 'Enter a valid period name, code and date range.' using errcode = '22023';
    end if;
    update public.academic_periods set name=pg_catalog.btrim(p_name),code=pg_catalog.btrim(p_code),
      starts_on=p_starts_on,ends_on=p_ends_on,updated_at=pg_catalog.now()
    where id=p_period_id and organisation_id=v_actor_org;
    insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
    values (v_actor_org,v_actor_id,v_actor_role,'academic_period.updated','academic_period',p_period_id,
      pg_catalog.jsonb_build_object('name',pg_catalog.btrim(p_name),'code',pg_catalog.btrim(p_code),
        'starts_on',p_starts_on,'ends_on',p_ends_on));
    return p_period_id;
  end if;

  v_next_status := p_status;
  if v_next_status not in ('active','completed','archived') then
    raise exception 'Choose a valid status transition.' using errcode = '22023';
  end if;
  if v_period.status='archived'
     or (v_period.status='planned' and v_next_status not in ('active','archived'))
     or (v_period.status='active' and v_next_status not in ('completed','archived'))
     or (v_period.status='completed' and v_next_status <> 'archived') then
    raise exception 'This academic-period status transition is not allowed.' using errcode = '55000';
  end if;
  if v_next_status='active' then
    perform 1 from public.organisations where id=v_actor_org for update;
    if exists (select 1 from public.academic_periods where organisation_id=v_actor_org
      and status='active' and id<>p_period_id) then
      raise exception 'Another academic period is already active. Close it before activating this one.' using errcode = '23505';
    end if;
  end if;
  update public.academic_periods set status=v_next_status,updated_at=pg_catalog.now()
  where id=p_period_id and organisation_id=v_actor_org;
  insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
  values (v_actor_org,v_actor_id,v_actor_role,'academic_period.status_changed','academic_period',p_period_id,
    pg_catalog.jsonb_build_object('previous_status',v_period.status,'new_status',v_next_status));
  return p_period_id;
end;
$function$;

revoke all on function private.manage_academic_period(text,uuid,text,text,date,date,text) from public,anon,authenticated;
grant execute on function private.manage_academic_period(text,uuid,text,text,date,date,text) to service_role;

create or replace function public.manage_academic_period(
  p_action text,p_period_id uuid default null,p_name text default null,p_code text default null,
  p_starts_on date default null,p_ends_on date default null,p_status text default null
)
returns uuid language sql security definer set search_path to ''
as $function$
  select private.manage_academic_period(p_action,p_period_id,p_name,p_code,p_starts_on,p_ends_on,p_status);
$function$;
revoke all on function public.manage_academic_period(text,uuid,text,text,date,date,text) from public,anon;
grant execute on function public.manage_academic_period(text,uuid,text,text,date,date,text) to authenticated;
