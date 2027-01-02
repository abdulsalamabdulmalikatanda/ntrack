CREATE OR REPLACE FUNCTION public.create_attendance_award_period(p_starts_on date, p_name text DEFAULT NULL::text)
 RETURNS attendance_award_periods
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_settings public.attendance_award_settings%rowtype;
  v_org public.organisations%rowtype;
  v_end date;
  v_result public.attendance_award_periods%rowtype;
  v_snapshot jsonb;
begin
  select * into v_profile from public.profiles where id=v_actor and is_active and deleted_at is null;
  if v_actor is null or not found or v_profile.role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can create award periods.' using errcode='42501';
  end if;
  select * into v_org from public.organisations where id=v_profile.organisation_id and is_active;
  if not found then raise exception 'No active institution context is available.' using errcode='22023'; end if;
  select * into v_settings from public.attendance_award_settings where organisation_id=v_org.id;
  if not found then
    insert into public.attendance_award_settings(organisation_id) values(v_org.id) returning * into v_settings;
  end if;
  v_end := (p_starts_on + make_interval(months=>v_settings.period_months)) - 1;
  if exists (
    select 1 from public.attendance_award_periods p
    where p.organisation_id=v_org.id
      and daterange(p.starts_on,p.ends_on,'[]') && daterange(p_starts_on,v_end,'[]')
  ) then
    raise exception 'This award period overlaps an existing award period. Choose a different start date.' using errcode='23P01';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'shift_id',s.id,'name',s.name,'operating_days',s.operating_days,
    'start_time',s.suggested_start_time,'end_time',s.suggested_end_time,
    'on_time_grace_minutes',s.on_time_grace_minutes,'late_window_minutes',s.late_window_minutes
  ) order by s.sort_order,s.name),'[]'::jsonb)
  into v_snapshot from public.training_shifts s
  where s.organisation_id=v_org.id and s.is_active;
  insert into public.attendance_award_periods(
    organisation_id,name,starts_on,ends_on,period_months,minimum_expected_shifts,
    status,shift_schedule_snapshot,created_by
  ) values(
    v_org.id,coalesce(nullif(btrim(p_name),''),to_char(p_starts_on,'Mon YYYY')||' – '||to_char(v_end,'Mon YYYY')),
    p_starts_on,v_end,v_settings.period_months,v_settings.minimum_expected_shifts,
    case when p_starts_on <= (now() at time zone v_org.timezone)::date and v_end >= (now() at time zone v_org.timezone)::date then 'active' else 'scheduled' end,
    v_snapshot,v_actor
  ) returning * into v_result;
  return v_result;
exception when unique_violation then
  raise exception 'An award period already exists for these dates.' using errcode='23505';
end;
$function$

grant execute on function public.create_attendance_award_period(date,text) to authenticated;
