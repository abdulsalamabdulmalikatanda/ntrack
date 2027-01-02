create extension if not exists pg_cron with schema pg_catalog;

create or replace function private.run_batch_session_state_automation(
  p_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_opened integer := 0;
  v_closed integer := 0;
  v_finalized integer := 0;
  v_attendance_finalized integer := 0;
begin
  select opened_count, closed_count, finalized_count
    into v_opened, v_closed, v_finalized
  from private.refresh_batch_session_states(p_at);

  v_attendance_finalized := private.refresh_attendance_states(p_at);

  return pg_catalog.jsonb_build_object(
    'opened_count', v_opened,
    'closed_count', v_closed,
    'session_finalized_count', v_finalized,
    'attendance_records_finalized', v_attendance_finalized,
    'ran_at', p_at
  );
end;
$function$;

create or replace function private.run_batch_session_generation(
  p_reference_date date default current_date
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_reference_date is null then
    raise exception 'A valid reference date is required.' using errcode = '22023';
  end if;

  return private.generate_batch_sessions(
    p_reference_date - 1,
    p_reference_date + 60,
    null
  );
end;
$function$;

revoke all on function private.run_batch_session_state_automation(timestamptz)
  from public, anon, authenticated;
revoke all on function private.run_batch_session_generation(date)
  from public, anon, authenticated;
grant execute on function private.run_batch_session_state_automation(timestamptz)
  to postgres, service_role;
grant execute on function private.run_batch_session_generation(date)
  to postgres, service_role;

select cron.schedule(
  'ntrack-session-state-refresh',
  '* * * * *',
  'select private.run_batch_session_state_automation(now());'
);

select cron.schedule(
  'ntrack-session-generation',
  '10 0 * * *',
  'select private.run_batch_session_generation(current_date);'
);
