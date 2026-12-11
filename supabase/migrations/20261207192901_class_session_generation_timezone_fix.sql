drop function if exists private.run_batch_session_generation(date);

create function private.run_batch_session_generation(
  p_at timestamptz default now()
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_batch record;
  v_local_today date;
  v_inserted integer;
  v_total integer := 0;
begin
  if p_at is null then
    raise exception 'A valid reference timestamp is required.' using errcode = '22023';
  end if;

  for v_batch in
    select b.id, o.timezone
    from public.training_batches b
    join public.organisations o on o.id = b.organisation_id
    where b.status = 'active'
  loop
    v_local_today := pg_catalog.timezone(
      coalesce(nullif(v_batch.timezone, ''), 'UTC'),
      p_at
    )::date;

    v_inserted := private.generate_batch_sessions(
      v_local_today,
      v_local_today + 60,
      v_batch.id
    );
    v_total := v_total + v_inserted;
  end loop;

  return v_total;
end;
$function$;

revoke all on function private.run_batch_session_generation(timestamptz)
  from public, anon, authenticated;
grant execute on function private.run_batch_session_generation(timestamptz)
  to postgres, service_role;

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'ntrack-session-generation'),
  command := 'select private.run_batch_session_generation(now());'
);
