-- Automatically initialise and roll forward shift-attendance award periods.
-- Periods are calendar-contiguous; pending certificate review never blocks the next cycle.
create or replace function private.ensure_attendance_award_periods()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_org record;
  v_settings public.attendance_award_settings%rowtype;
  v_latest public.attendance_award_periods%rowtype;
  v_start date;
  v_end date;
  v_today date;
  v_snapshot jsonb;
  v_guard integer;
begin
  for v_org in
    select o.id, o.timezone from public.organisations o where o.is_active
  loop
    insert into public.attendance_award_settings(organisation_id)
    values (v_org.id) on conflict (organisation_id) do nothing;

    select * into v_settings from public.attendance_award_settings where organisation_id = v_org.id;
    v_today := (now() at time zone coalesce(nullif(v_org.timezone, ''), 'Africa/Lagos'))::date;

    select * into v_latest
    from public.attendance_award_periods
    where organisation_id = v_org.id
    order by ends_on desc, starts_on desc limit 1;

    if not found then
      v_start := date_trunc('month', v_today + interval '1 month')::date;
    else
      if v_latest.ends_on >= v_today then continue; end if;
      v_start := v_latest.ends_on + 1;
    end if;

    v_guard := 0;
    loop
      v_end := ((v_start + make_interval(months => v_settings.period_months)) - interval '1 day')::date;

      select coalesce(jsonb_agg(jsonb_build_object(
        'shift_id', s.id, 'name', s.name, 'operating_days', s.operating_days,
        'start_time', s.suggested_start_time, 'end_time', s.suggested_end_time,
        'on_time_grace_minutes', s.on_time_grace_minutes, 'late_window_minutes', s.late_window_minutes
      ) order by s.sort_order, s.name), '[]'::jsonb)
      into v_snapshot
      from public.training_shifts s
      where s.organisation_id = v_org.id and s.is_active;

      insert into public.attendance_award_periods(
        organisation_id, name, starts_on, ends_on, period_months,
        minimum_expected_shifts, status, shift_schedule_snapshot
      )
      values (
        v_org.id, to_char(v_start, 'Mon YYYY') || ' – ' || to_char(v_end, 'Mon YYYY'),
        v_start, v_end, v_settings.period_months, v_settings.minimum_expected_shifts,
        case when v_start <= v_today and v_end >= v_today then 'active' else 'scheduled' end,
        v_snapshot
      )
      on conflict (organisation_id, starts_on, ends_on) do nothing;

      exit when v_end >= v_today;
      v_start := v_end + 1;
      v_guard := v_guard + 1;
      exit when v_guard >= 120;
    end loop;
  end loop;
end;
$$;

revoke all on function private.ensure_attendance_award_periods() from public, anon, authenticated;
grant execute on function private.ensure_attendance_award_periods() to postgres, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'ntrack-ensure-attendance-award-periods';
select cron.schedule('ntrack-ensure-attendance-award-periods', '5 0 * * *', 'select private.ensure_attendance_award_periods();');
select private.ensure_attendance_award_periods();
