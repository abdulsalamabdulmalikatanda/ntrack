alter table public.batch_timetables
  add column if not exists instructor_profile_id uuid,
  add column if not exists delivery_mode text not null default 'in_person';

alter table public.batch_timetables
  add constraint batch_timetables_instructor_same_org_fk
  foreign key (organisation_id, instructor_profile_id)
  references public.profiles(organisation_id, id)
  on delete restrict;

alter table public.batch_timetables
  add constraint batch_timetables_delivery_mode_check
  check (delivery_mode in ('in_person', 'online', 'hybrid'));

create index if not exists batch_timetables_instructor_profile_idx
  on public.batch_timetables(organisation_id, instructor_profile_id, status);

create or replace function private.manage_batch_timetable_v2(
  p_action text, p_timetable_id uuid, p_batch_id uuid, p_schedule_type text,
  p_title text, p_weekday_numbers smallint[], p_one_time_date date,
  p_starts_on date, p_ends_on date, p_start_time time, p_end_time time,
  p_room text, p_meeting_url text, p_closeout_minutes smallint,
  p_instructor_profile_id uuid, p_delivery_mode text
) returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_org uuid;
  v_role text;
  v_timetable_id uuid;
  v_room text := nullif(pg_catalog.btrim(p_room), '');
  v_url text := nullif(pg_catalog.btrim(p_meeting_url), '');
begin
  if v_actor is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;
  select p.organisation_id, p.role into v_org, v_role
  from public.profiles p where p.id = v_actor and p.is_active = true;
  if v_role not in ('admin', 'super_admin') or v_org is null then
    raise exception 'An active institutional administrator is required.' using errcode = '42501';
  end if;
  if p_delivery_mode not in ('in_person', 'online', 'hybrid') then
    raise exception 'Choose an in-person, online or hybrid delivery method.' using errcode = '22023';
  end if;
  if p_instructor_profile_id is null or not exists (
    select 1 from public.batch_instructors bi
    join public.profiles ip on ip.id = bi.instructor_profile_id
      and ip.organisation_id = bi.organisation_id and ip.is_active = true
    where bi.organisation_id = v_org and bi.batch_id = p_batch_id
      and bi.instructor_profile_id = p_instructor_profile_id and bi.status = 'active'
      and (bi.ends_on is null or bi.ends_on >= coalesce(p_one_time_date, p_starts_on, current_date))
      and bi.starts_on <= coalesce(p_one_time_date, p_ends_on, date '9999-12-31')
  ) then
    raise exception 'Choose an active instructor assigned to this Section for the timetable dates.' using errcode = '22023';
  end if;
  if p_delivery_mode in ('in_person', 'hybrid') and v_room is null then
    raise exception 'Enter the classroom, laboratory or physical venue.' using errcode = '22023';
  end if;
  if p_delivery_mode in ('online', 'hybrid') and
    (v_url is null or pg_catalog.length(v_url) > 500 or v_url !~* '^https://') then
    raise exception 'Enter a valid secure online meeting link (https://).' using errcode = '22023';
  end if;
  if p_delivery_mode = 'in_person' then v_url := null;
  elsif p_delivery_mode = 'online' then v_room := null;
  end if;
  v_timetable_id := private.manage_batch_timetable(
    p_action, p_timetable_id, p_batch_id, p_schedule_type, p_title,
    p_weekday_numbers, p_one_time_date, p_starts_on, p_ends_on,
    p_start_time, p_end_time, v_room, v_url, p_closeout_minutes
  );
  update public.batch_timetables
  set instructor_profile_id = p_instructor_profile_id, delivery_mode = p_delivery_mode,
      room = v_room, meeting_url = v_url, updated_at = pg_catalog.now()
  where id = v_timetable_id and organisation_id = v_org;
  insert into public.audit_logs(
    organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id, metadata
  ) values (
    v_org, v_actor, v_role, 'timetable.assignment_configured', 'batch_timetable',
    v_timetable_id,
    pg_catalog.jsonb_build_object(
      'instructor_profile_id', p_instructor_profile_id,
      'delivery_mode', p_delivery_mode, 'room', v_room, 'has_meeting_link', v_url is not null
    )
  );
  return v_timetable_id;
end;
$function$;

create or replace function public.manage_batch_timetable_v2(
  p_action text, p_timetable_id uuid, p_batch_id uuid, p_schedule_type text,
  p_title text, p_weekday_numbers smallint[], p_one_time_date date,
  p_starts_on date, p_ends_on date, p_start_time time, p_end_time time,
  p_room text, p_meeting_url text, p_closeout_minutes smallint,
  p_instructor_profile_id uuid, p_delivery_mode text
) returns uuid
language sql security definer set search_path = ''
as $function$
  select private.manage_batch_timetable_v2(
    p_action, p_timetable_id, p_batch_id, p_schedule_type, p_title,
    p_weekday_numbers, p_one_time_date, p_starts_on, p_ends_on,
    p_start_time, p_end_time, p_room, p_meeting_url, p_closeout_minutes,
    p_instructor_profile_id, p_delivery_mode
  );
$function$;

revoke all on function private.manage_batch_timetable_v2(text,uuid,uuid,text,text,smallint[],date,date,date,time,time,text,text,smallint,uuid,text) from public, anon, authenticated;
grant execute on function private.manage_batch_timetable_v2(text,uuid,uuid,text,text,smallint[],date,date,date,time,time,text,text,smallint,uuid,text) to postgres;
revoke all on function public.manage_batch_timetable_v2(text,uuid,uuid,text,text,smallint[],date,date,date,time,time,text,text,smallint,uuid,text) from public, anon;
grant execute on function public.manage_batch_timetable_v2(text,uuid,uuid,text,text,smallint[],date,date,date,time,time,text,text,smallint,uuid,text) to authenticated;
notify pgrst, 'reload schema';
