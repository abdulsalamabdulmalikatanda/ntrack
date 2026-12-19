create or replace function private.manage_batch_timetable(
  p_action text,
  p_timetable_id uuid default null,
  p_batch_id uuid default null,
  p_schedule_type text default null,
  p_title text default null,
  p_weekday_numbers smallint[] default null,
  p_one_time_date date default null,
  p_starts_on date default null,
  p_ends_on date default null,
  p_start_time time without time zone default null,
  p_end_time time without time zone default null,
  p_room text default null,
  p_meeting_url text default null,
  p_closeout_minutes smallint default 15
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
  v_item public.batch_timetables%rowtype;
  v_id uuid;
  v_weekdays smallint[];
  v_title text := nullif(pg_catalog.btrim(p_title), '');
  v_room text := nullif(pg_catalog.btrim(p_room), '');
  v_meeting_url text := nullif(pg_catalog.btrim(p_meeting_url), '');
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  select p.role, p.organisation_id into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_role not in ('admin','super_admin') or v_actor_org is null then
    raise exception 'An active institutional administrator is required.' using errcode = '42501';
  end if;

  if p_action not in ('create','update') then
    raise exception 'Unsupported timetable operation.' using errcode = '22023';
  end if;

  if p_batch_id is null or p_schedule_type not in ('weekly','one_time')
     or v_title is null or pg_catalog.length(v_title) not between 2 and 160
     or p_start_time is null or p_end_time is null or p_end_time <= p_start_time
     or p_closeout_minutes is null or p_closeout_minutes not between 0 and 240
     or (v_room is not null and pg_catalog.length(v_room)>120)
     or (v_meeting_url is not null and (pg_catalog.length(v_meeting_url)>500 or v_meeting_url !~* '^https://'))
  then
    raise exception 'Enter a valid section, title, schedule, time range and optional room or secure meeting link.' using errcode='22023';
  end if;

  if p_schedule_type='weekly' then
    select array_agg(distinct d order by d) into v_weekdays
    from unnest(coalesce(p_weekday_numbers, array[]::smallint[])) as d;
    if v_weekdays is null or pg_catalog.cardinality(v_weekdays) not between 1 and 7
       or not (v_weekdays <@ array[1,2,3,4,5,6,7]::smallint[])
       or p_starts_on is null or p_one_time_date is not null
       or (p_ends_on is not null and p_ends_on < p_starts_on) then
      raise exception 'A weekly timetable needs at least one valid weekday and a valid start/end date range.' using errcode='22023';
    end if;
  else
    v_weekdays := null;
    if p_one_time_date is null or p_starts_on is not null or p_ends_on is not null
       or p_weekday_numbers is not null then
      raise exception 'A one-time timetable needs one date and no recurring weekdays or date range.' using errcode='22023';
    end if;
  end if;

  select * into v_batch
  from public.training_batches
  where id=p_batch_id and organisation_id=v_actor_org
    and status in ('planned','active');
  if not found then
    raise exception 'Choose a planned or active Section in your institution.' using errcode='22023';
  end if;

  if p_action='create' then
    insert into public.batch_timetables(
      organisation_id,batch_id,schedule_type,title,weekday_numbers,one_time_date,
      starts_on,ends_on,start_time,end_time,room,meeting_url,closeout_minutes,status,created_by
    ) values (
      v_actor_org,p_batch_id,p_schedule_type,v_title,v_weekdays,p_one_time_date,
      p_starts_on,p_ends_on,p_start_time,p_end_time,v_room,v_meeting_url,p_closeout_minutes,'draft',v_actor_id
    ) returning id into v_id;

    insert into public.audit_logs(organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
    values(v_actor_org,v_actor_id,v_actor_role,'timetable.created','batch_timetable',v_id,
      pg_catalog.jsonb_build_object('batch_id',p_batch_id,'schedule_type',p_schedule_type,'title',v_title));
    return v_id;
  end if;

  select * into v_item from public.batch_timetables
  where id=p_timetable_id and organisation_id=v_actor_org
  for update;
  if not found then
    raise exception 'Timetable entry not found.' using errcode='P0002';
  end if;
  if v_item.status not in ('draft','paused') then
    raise exception 'Only draft or paused timetable entries can be edited. Published and archived schedules retain their history.' using errcode='55000';
  end if;

  update public.batch_timetables
  set batch_id=p_batch_id,schedule_type=p_schedule_type,title=v_title,
      weekday_numbers=v_weekdays,one_time_date=p_one_time_date,
      starts_on=p_starts_on,ends_on=p_ends_on,start_time=p_start_time,end_time=p_end_time,
      room=v_room,meeting_url=v_meeting_url,closeout_minutes=p_closeout_minutes,
      status='draft',updated_at=pg_catalog.now()
  where id=p_timetable_id and organisation_id=v_actor_org;

  insert into public.audit_logs(organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
  values(v_actor_org,v_actor_id,v_actor_role,'timetable.updated','batch_timetable',p_timetable_id,
    pg_catalog.jsonb_build_object('batch_id',p_batch_id,'schedule_type',p_schedule_type,'title',v_title));
  return p_timetable_id;
end;
$function$;

create or replace function public.manage_batch_timetable(
  p_action text,
  p_timetable_id uuid default null,
  p_batch_id uuid default null,
  p_schedule_type text default null,
  p_title text default null,
  p_weekday_numbers smallint[] default null,
  p_one_time_date date default null,
  p_starts_on date default null,
  p_ends_on date default null,
  p_start_time time without time zone default null,
  p_end_time time without time zone default null,
  p_room text default null,
  p_meeting_url text default null,
  p_closeout_minutes smallint default 15
)
returns uuid
language sql
security definer
set search_path to ''
as $function$
  select private.manage_batch_timetable(
    p_action,p_timetable_id,p_batch_id,p_schedule_type,p_title,p_weekday_numbers,
    p_one_time_date,p_starts_on,p_ends_on,p_start_time,p_end_time,p_room,p_meeting_url,p_closeout_minutes
  );
$function$;

revoke all on function public.manage_batch_timetable(text,uuid,uuid,text,text,smallint[],date,date,date,time without time zone,time without time zone,text,text,smallint) from public, anon;
grant execute on function public.manage_batch_timetable(text,uuid,uuid,text,text,smallint[],date,date,date,time without time zone,time without time zone,text,text,smallint) to authenticated;
