alter table public.audit_logs drop constraint if exists audit_logs_entity_type_check;
alter table public.audit_logs add constraint audit_logs_entity_type_check
  check (entity_type = any (array[
    'account_invitation','profile','student_registration','academic_period','programme','course','batch',
    'instructor_assignment','student_enrolment','timetable','class_session','attendance','certificate',
    'device','organisation','training_shift'
  ]::text[]));

create or replace function private.manage_training_shift(
  p_action text,
  p_shift_id uuid default null,
  p_name text default null,
  p_suggested_start_time time without time zone default null,
  p_suggested_end_time time without time zone default null,
  p_sort_order integer default 0,
  p_is_active boolean default true
)
returns table(id uuid, organisation_id uuid, name text, sort_order integer,
  suggested_start_time time without time zone, suggested_end_time time without time zone,
  is_active boolean, created_at timestamptz, updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor public.profiles%rowtype;
  v_shift public.training_shifts%rowtype;
  v_action text := pg_catalog.lower(pg_catalog.btrim(p_action));
begin
  select * into v_actor
  from public.profiles
  where profiles.id = (select auth.uid())
    and profiles.is_active = true
    and profiles.role = 'super_admin';

  if not found then
    raise exception 'Only an active Super Admin can manage training shifts.'
      using errcode = '42501';
  end if;

  if v_action not in ('create','update','set_status') then
    raise exception 'Unsupported training shift action.' using errcode = '22023';
  end if;

  if v_action in ('create','update') then
    if nullif(pg_catalog.btrim(p_name), '') is null or pg_catalog.length(pg_catalog.btrim(p_name)) > 80 then
      raise exception 'Enter a shift name between 1 and 80 characters.' using errcode = '22023';
    end if;
    if p_suggested_start_time is not null and p_suggested_end_time is not null
       and p_suggested_end_time <= p_suggested_start_time then
      raise exception 'The suggested end time must be later than the start time.' using errcode = '22023';
    end if;
  end if;

  if v_action = 'create' then
    if exists (select 1 from public.training_shifts s
      where s.organisation_id = v_actor.organisation_id
      and pg_catalog.lower(s.name) = pg_catalog.lower(pg_catalog.btrim(p_name))) then
      raise exception 'A training shift with this name already exists.' using errcode = '23505';
    end if;
    insert into public.training_shifts (organisation_id,name,sort_order,suggested_start_time,suggested_end_time,is_active)
    values (v_actor.organisation_id,pg_catalog.btrim(p_name),greatest(coalesce(p_sort_order,0),0),
      p_suggested_start_time,p_suggested_end_time,true)
    returning * into v_shift;
  elsif v_action = 'update' then
    update public.training_shifts s
    set name=pg_catalog.btrim(p_name), sort_order=greatest(coalesce(p_sort_order,s.sort_order),0),
        suggested_start_time=p_suggested_start_time, suggested_end_time=p_suggested_end_time,
        updated_at=pg_catalog.now()
    where s.id=p_shift_id and s.organisation_id=v_actor.organisation_id
    returning * into v_shift;
  else
    update public.training_shifts s
    set is_active=coalesce(p_is_active,false), updated_at=pg_catalog.now()
    where s.id=p_shift_id and s.organisation_id=v_actor.organisation_id
    returning * into v_shift;
  end if;

  if not found then
    raise exception 'The requested training shift was not found in your institution.' using errcode = 'P0002';
  end if;

  insert into public.audit_logs (
    organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,outcome,reason,metadata
  ) values (
    v_actor.organisation_id,v_actor.id,'super_admin',
    case v_action when 'create' then 'training_shift.created'
      when 'update' then 'training_shift.updated' else 'training_shift.status_changed' end,
    'training_shift',v_shift.id,'success','Training shift configuration changed.',
    jsonb_build_object('name',v_shift.name,'is_active',v_shift.is_active)
  );

  return query select v_shift.id,v_shift.organisation_id,v_shift.name,v_shift.sort_order,
    v_shift.suggested_start_time,v_shift.suggested_end_time,v_shift.is_active,v_shift.created_at,v_shift.updated_at;
end;
$function$;

revoke all on function private.manage_training_shift(text,uuid,text,time without time zone,time without time zone,integer,boolean) from public, anon, authenticated;
grant execute on function private.manage_training_shift(text,uuid,text,time without time zone,time without time zone,integer,boolean) to authenticated;

create or replace function public.manage_training_shift(
  p_action text,
  p_shift_id uuid default null,
  p_name text default null,
  p_suggested_start_time time without time zone default null,
  p_suggested_end_time time without time zone default null,
  p_sort_order integer default 0,
  p_is_active boolean default true
)
returns table(id uuid, organisation_id uuid, name text, sort_order integer,
  suggested_start_time time without time zone, suggested_end_time time without time zone,
  is_active boolean, created_at timestamptz, updated_at timestamptz)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.manage_training_shift(
    p_action,p_shift_id,p_name,p_suggested_start_time,p_suggested_end_time,p_sort_order,p_is_active
  );
$function$;

revoke all on function public.manage_training_shift(text,uuid,text,time without time zone,time without time zone,integer,boolean) from public, anon;
grant execute on function public.manage_training_shift(text,uuid,text,time without time zone,time without time zone,integer,boolean) to authenticated;
