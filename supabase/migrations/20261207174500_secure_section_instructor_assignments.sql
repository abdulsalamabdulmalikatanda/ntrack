-- Secure lifecycle management for instructor-to-section assignments.
-- Internal table names remain batch_* to preserve all downstream references.

create unique index if not exists batch_instructors_one_active_lead_per_batch
  on public.batch_instructors (organisation_id, batch_id)
  where status = 'active' and assignment_role = 'lead';

create unique index if not exists batch_instructors_one_active_assignment_per_instructor
  on public.batch_instructors (organisation_id, batch_id, instructor_profile_id)
  where status = 'active';

create or replace function private.assign_instructor_to_batch(
  p_batch_id uuid,
  p_instructor_profile_id uuid,
  p_assignment_role text default 'lead',
  p_starts_on date default null,
  p_ends_on date default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_actor_org uuid;
  v_batch_org uuid;
  v_instructor_org uuid;
  v_timezone text;
  v_effective_start date;
  v_new_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;
  if p_assignment_role not in ('lead', 'assistant') then
    raise exception 'Assignment role must be lead or assistant.' using errcode = '22023';
  end if;
  if p_ends_on is not null and p_starts_on is not null and p_ends_on < p_starts_on then
    raise exception 'The assignment end date must be on or after its start date.' using errcode = '22023';
  end if;

  select p.role, p.organisation_id into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;
  if v_actor_role is null or v_actor_role not in ('admin', 'super_admin') or v_actor_org is null then
    raise exception 'Only an active institutional Admin or Super Admin can assign instructors.' using errcode = '42501';
  end if;

  select b.organisation_id into v_batch_org
  from public.training_batches b
  where b.id = p_batch_id and b.status in ('planned', 'active')
  for update;
  if v_batch_org is null then
    raise exception 'Section not found or not assignable.' using errcode = 'P0002';
  end if;
  if v_actor_role = 'admin' and v_actor_org is distinct from v_batch_org then
    raise exception 'Admins can manage assignments only in their organisation.' using errcode = '42501';
  end if;

  select p.organisation_id into v_instructor_org
  from public.profiles p
  where p.id = p_instructor_profile_id
    and p.role = 'instructor'
    and p.is_active = true;
  if v_instructor_org is null or v_instructor_org is distinct from v_batch_org then
    raise exception 'Choose an active instructor in the same institution as the section.' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_batch_id::text, 0));

  if exists (
    select 1 from public.batch_instructors bi
    where bi.organisation_id = v_batch_org
      and bi.batch_id = p_batch_id
      and bi.instructor_profile_id = p_instructor_profile_id
      and bi.status = 'active'
  ) then
    raise exception 'This instructor is already actively assigned to this section.' using errcode = '23505';
  end if;

  if p_assignment_role = 'lead' and exists (
    select 1 from public.batch_instructors bi
    where bi.organisation_id = v_batch_org
      and bi.batch_id = p_batch_id
      and bi.assignment_role = 'lead'
      and bi.status = 'active'
  ) then
    raise exception 'This section already has an active lead instructor.' using errcode = '23505';
  end if;

  select o.timezone into v_timezone
  from public.organisations o where o.id = v_batch_org;
  v_effective_start := coalesce(p_starts_on, pg_catalog.timezone(v_timezone, pg_catalog.now())::date);

  insert into public.batch_instructors (
    organisation_id, batch_id, instructor_profile_id, assignment_role,
    starts_on, ends_on, assigned_by
  ) values (
    v_batch_org, p_batch_id, p_instructor_profile_id, p_assignment_role,
    v_effective_start, p_ends_on, v_actor_id
  ) returning id into v_new_id;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id, metadata
  ) values (
    v_batch_org, v_actor_id, v_actor_role, 'instructor_assignment.created',
    'instructor_assignment', v_new_id,
    pg_catalog.jsonb_build_object(
      'batch_id', p_batch_id,
      'instructor_profile_id', p_instructor_profile_id,
      'assignment_role', p_assignment_role,
      'starts_on', v_effective_start,
      'ends_on', p_ends_on
    )
  );
  return v_new_id;
end;
$function$;

create or replace function private.manage_batch_instructor_assignment(
  p_action text,
  p_assignment_id uuid default null,
  p_batch_id uuid default null,
  p_instructor_profile_id uuid default null,
  p_assignment_role text default 'lead',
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
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_actor_org uuid;
  v_assignment public.batch_instructors%rowtype;
  v_batch_status text;
  v_instructor_active boolean;
  v_new_status text;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;
  select p.role, p.organisation_id into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;
  if v_actor_role is null or v_actor_role not in ('admin', 'super_admin') or v_actor_org is null then
    raise exception 'Only an active institutional Admin or Super Admin can manage instructor assignments.' using errcode = '42501';
  end if;

  if p_action = 'create' then
    return private.assign_instructor_to_batch(
      p_batch_id, p_instructor_profile_id, p_assignment_role, p_starts_on, p_ends_on
    );
  end if;

  if p_action <> 'set_status' or p_assignment_id is null or p_status not in ('active', 'inactive') then
    raise exception 'Choose a valid instructor-assignment operation and status.' using errcode = '22023';
  end if;

  select bi.* into v_assignment
  from public.batch_instructors bi
  where bi.id = p_assignment_id
  for update;
  if not found then
    raise exception 'Instructor assignment not found.' using errcode = 'P0002';
  end if;

  if v_actor_role = 'admin' and v_actor_org is distinct from v_assignment.organisation_id then
    raise exception 'Admins can manage assignments only in their organisation.' using errcode = '42501';
  end if;

  select b.status into v_batch_status
  from public.training_batches b
  where b.id = v_assignment.batch_id
    and b.organisation_id = v_assignment.organisation_id
  for update;

  if p_status = 'active' then
    if v_batch_status not in ('planned', 'active') then
      raise exception 'Only planned or active sections can have active instructor assignments.' using errcode = '55000';
    end if;

    select p.is_active into v_instructor_active
    from public.profiles p
    where p.id = v_assignment.instructor_profile_id
      and p.organisation_id = v_assignment.organisation_id
      and p.role = 'instructor';

    if v_instructor_active is distinct from true then
      raise exception 'The instructor account must be active before reactivating this assignment.' using errcode = '55000';
    end if;

    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_assignment.batch_id::text, 0));

    if exists (
      select 1 from public.batch_instructors other
      where other.id <> v_assignment.id
        and other.organisation_id = v_assignment.organisation_id
        and other.batch_id = v_assignment.batch_id
        and other.instructor_profile_id = v_assignment.instructor_profile_id
        and other.status = 'active'
    ) then
      raise exception 'This instructor already has an active assignment in this section.' using errcode = '23505';
    end if;

    if v_assignment.assignment_role = 'lead' and exists (
      select 1 from public.batch_instructors other
      where other.id <> v_assignment.id
        and other.organisation_id = v_assignment.organisation_id
        and other.batch_id = v_assignment.batch_id
        and other.assignment_role = 'lead'
        and other.status = 'active'
    ) then
      raise exception 'This section already has an active lead instructor.' using errcode = '23505';
    end if;
  end if;

  v_new_status := p_status;
  update public.batch_instructors
  set status = v_new_status, updated_at = pg_catalog.now()
  where id = p_assignment_id;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id, metadata
  ) values (
    v_assignment.organisation_id, v_actor_id, v_actor_role,
    'instructor_assignment.status_changed', 'instructor_assignment', p_assignment_id,
    pg_catalog.jsonb_build_object('previous_status', v_assignment.status, 'new_status', v_new_status)
  );
  return p_assignment_id;
end;
$function$;

create or replace function public.manage_batch_instructor_assignment(
  p_action text,
  p_assignment_id uuid default null,
  p_batch_id uuid default null,
  p_instructor_profile_id uuid default null,
  p_assignment_role text default 'lead',
  p_starts_on date default null,
  p_ends_on date default null,
  p_status text default null
)
returns uuid
language sql
security definer
set search_path to ''
as $function$
  select private.manage_batch_instructor_assignment(
    p_action, p_assignment_id, p_batch_id, p_instructor_profile_id,
    p_assignment_role, p_starts_on, p_ends_on, p_status
  );
$function$;

revoke all on function public.manage_batch_instructor_assignment(text,uuid,uuid,uuid,text,date,date,text) from public, anon;
grant execute on function public.manage_batch_instructor_assignment(text,uuid,uuid,uuid,text,date,date,text) to authenticated, service_role;
