-- Make training shifts optional so institutions can organise sections without fixed shift labels.
-- Existing training_batches IDs remain unchanged; all enrolment, instructor, timetable,
-- session, attendance and certificate relationships continue to reference the same records.

alter table public.training_batches
  alter column shift_id drop not null;

create or replace function private.manage_training_batch(
  p_action text,
  p_batch_id uuid default null,
  p_course_id uuid default null,
  p_academic_period_id uuid default null,
  p_shift_id uuid default null,
  p_batch_code text default null,
  p_display_name text default null,
  p_capacity integer default null,
  p_starts_on date default null,
  p_ends_on date default null,
  p_notes text default null,
  p_status text default null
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
  v_batch public.training_batches%rowtype;
  v_course public.courses%rowtype;
  v_period public.academic_periods%rowtype;
  v_shift public.training_shifts%rowtype;
  v_batch_id uuid;
  v_next_status text;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  select p.role, p.organisation_id into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_role not in ('admin', 'super_admin') or v_actor_org is null then
    raise exception 'An active institutional administrator is required.' using errcode = '42501';
  end if;

  if p_action not in ('create', 'update', 'set_status') then
    raise exception 'Unsupported section operation.' using errcode = '22023';
  end if;

  if p_action in ('create', 'update') then
    if p_course_id is null or p_academic_period_id is null
      or p_batch_code is null or p_batch_code !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'
      or p_display_name is null or length(pg_catalog.btrim(p_display_name)) not between 2 and 120
      or (p_capacity is not null and p_capacity not between 1 and 10000)
      or (p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on)
      or (p_notes is not null and length(p_notes) > 2000) then
      raise exception 'Enter a valid section code, name, course, academic period and optional details.' using errcode = '22023';
    end if;

    select * into v_course from public.courses
    where id = p_course_id and organisation_id = v_actor_org and is_active = true;
    if not found then
      raise exception 'Choose an active course in this institution.' using errcode = '22023';
    end if;

    select * into v_period from public.academic_periods
    where id = p_academic_period_id and organisation_id = v_actor_org
      and status in ('planned', 'active');
    if not found then
      raise exception 'Choose a planned or active academic period.' using errcode = '22023';
    end if;

    if p_shift_id is not null then
      select * into v_shift from public.training_shifts
      where id = p_shift_id and organisation_id = v_actor_org and is_active = true;
      if not found then
        raise exception 'Choose an active training shift or leave it empty.' using errcode = '22023';
      end if;
    end if;

    if (p_starts_on is not null and p_starts_on < v_period.starts_on)
      or (p_ends_on is not null and p_ends_on > v_period.ends_on) then
      raise exception 'Section dates must fall within the selected academic period.' using errcode = '22023';
    end if;
  end if;

  if p_action = 'create' then
    insert into public.training_batches (
      organisation_id, course_id, academic_period_id, shift_id, batch_code, display_name,
      capacity, status, starts_on, ends_on, notes
    ) values (
      v_actor_org, p_course_id, p_academic_period_id, p_shift_id,
      pg_catalog.btrim(p_batch_code), pg_catalog.btrim(p_display_name),
      p_capacity, 'planned', p_starts_on, p_ends_on,
      nullif(pg_catalog.btrim(p_notes), '')
    ) returning id into v_batch_id;

    insert into public.audit_logs (
      organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id, metadata
    ) values (
      v_actor_org, v_actor_id, v_actor_role, 'section.created', 'batch', v_batch_id,
      pg_catalog.jsonb_build_object(
        'batch_code', pg_catalog.btrim(p_batch_code),
        'display_name', pg_catalog.btrim(p_display_name),
        'course_id', p_course_id,
        'academic_period_id', p_academic_period_id,
        'shift_id', p_shift_id
      )
    );
    return v_batch_id;
  end if;

  select * into v_batch from public.training_batches
  where id = p_batch_id and organisation_id = v_actor_org
  for update;
  if not found then
    raise exception 'Section not found.' using errcode = 'P0002';
  end if;

  if p_action = 'update' then
    if v_batch.status <> 'planned' then
      raise exception 'Only planned sections can be edited. Active and historical sections retain their original setup.' using errcode = '55000';
    end if;

    update public.training_batches set
      course_id = p_course_id,
      academic_period_id = p_academic_period_id,
      shift_id = p_shift_id,
      batch_code = pg_catalog.btrim(p_batch_code),
      display_name = pg_catalog.btrim(p_display_name),
      capacity = p_capacity,
      starts_on = p_starts_on,
      ends_on = p_ends_on,
      notes = nullif(pg_catalog.btrim(p_notes), ''),
      updated_at = pg_catalog.now()
    where id = p_batch_id and organisation_id = v_actor_org;

    insert into public.audit_logs (
      organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id, metadata
    ) values (
      v_actor_org, v_actor_id, v_actor_role, 'section.updated', 'batch', p_batch_id,
      pg_catalog.jsonb_build_object(
        'batch_code', pg_catalog.btrim(p_batch_code),
        'display_name', pg_catalog.btrim(p_display_name),
        'course_id', p_course_id,
        'academic_period_id', p_academic_period_id,
        'shift_id', p_shift_id
      )
    );
    return p_batch_id;
  end if;

  v_next_status := p_status;
  if v_next_status not in ('active', 'completed', 'cancelled', 'archived') then
    raise exception 'Choose a valid section status.' using errcode = '22023';
  end if;

  if v_batch.status = 'archived'
    or (v_batch.status = 'planned' and v_next_status not in ('active', 'cancelled', 'archived'))
    or (v_batch.status = 'active' and v_next_status not in ('completed', 'cancelled'))
    or (v_batch.status = 'completed' and v_next_status <> 'archived')
    or (v_batch.status = 'cancelled' and v_next_status <> 'archived') then
    raise exception 'This section status transition is not allowed.' using errcode = '55000';
  end if;

  if v_next_status = 'active' then
    if not exists (
      select 1 from public.academic_periods ap
      where ap.id = v_batch.academic_period_id
        and ap.organisation_id = v_actor_org and ap.status = 'active'
    ) then
      raise exception 'Activate the academic period before activating this section.' using errcode = '55000';
    end if;

    if not exists (
      select 1 from public.courses c
      where c.id = v_batch.course_id
        and c.organisation_id = v_actor_org and c.is_active = true
    ) then
      raise exception 'The section course must be active.' using errcode = '55000';
    end if;

    if v_batch.shift_id is not null and not exists (
      select 1 from public.training_shifts s
      where s.id = v_batch.shift_id
        and s.organisation_id = v_actor_org and s.is_active = true
    ) then
      raise exception 'The selected training shift must be active, or removed before activation.' using errcode = '55000';
    end if;
  end if;

  update public.training_batches
  set status = v_next_status, updated_at = pg_catalog.now()
  where id = p_batch_id and organisation_id = v_actor_org;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id, metadata
  ) values (
    v_actor_org, v_actor_id, v_actor_role, 'section.status_changed', 'batch', p_batch_id,
    pg_catalog.jsonb_build_object('previous_status', v_batch.status, 'new_status', v_next_status)
  );
  return p_batch_id;
end;
$function$;
