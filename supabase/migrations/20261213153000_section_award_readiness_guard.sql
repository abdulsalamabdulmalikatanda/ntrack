-- Ensure even direct Admin RPC calls cannot calculate awards before attendance is complete.
create or replace function public.calculate_section_attendance_awards(
  p_batch_id uuid,
  p_academic_period_id uuid
)
returns table (
  calculation_run_id uuid,
  result_count integer,
  eligible_count integer,
  from_date date,
  through_date date
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_role text;
  v_org uuid;
  v_period uuid;
  v_from date;
  v_through date;
  v_run record;
begin
  select p.role into v_role
  from public.profiles p
  where p.id = v_actor and p.is_active = true;

  if v_actor is null or v_role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can access Section awards.'
      using errcode = '42501';
  end if;

  select tb.organisation_id, tb.academic_period_id,
         coalesce(tb.starts_on, ap.starts_on),
         coalesce(tb.ends_on, ap.ends_on)
    into v_org, v_period, v_from, v_through
  from public.training_batches tb
  join public.academic_periods ap
    on ap.id = tb.academic_period_id and ap.organisation_id = tb.organisation_id
  where tb.id = p_batch_id and tb.status = 'completed';

  if v_org is null
     or v_period is distinct from p_academic_period_id
     or not private.can_manage_batch_attendance(v_org, p_batch_id) then
    raise exception 'Completed Section not found, or access denied.'
      using errcode = '42501';
  end if;

  if v_from is null or v_through is null
     or not exists (
       select 1 from public.batch_sessions bs
       where bs.batch_id = p_batch_id
         and bs.session_date between v_from and v_through
         and bs.status <> 'cancelled'
     )
     or exists (
       select 1 from public.batch_sessions bs
       where bs.batch_id = p_batch_id
         and bs.session_date between v_from and v_through
         and bs.status <> 'cancelled'
         and bs.attendance_finalized_at is null
     ) then
    raise exception 'Awards can be calculated only after all relevant attendance sessions are finalised.'
      using errcode = '55000';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_batch_id::text, 0)
  );

  if exists (
    select 1 from private.award_section_automation a
    where a.batch_id = p_batch_id
      and a.academic_period_id = p_academic_period_id
      and a.status = 'completed'
      and a.calculation_run_id is not null
  ) then
    return query
    select r.id, r.result_count,
           (select count(*)::integer from public.award_eligibility ae
            where ae.calculation_run_id = r.id and ae.is_eligible),
           r.from_date, r.through_date
    from private.award_section_automation a
    join public.award_calculation_runs r on r.id = a.calculation_run_id
    where a.batch_id = p_batch_id
      and a.academic_period_id = p_academic_period_id
      and a.status = 'completed';
    return;
  end if;

  select * into v_run
  from private.calculate_section_attendance_awards_internal(
    p_batch_id, p_academic_period_id, v_actor, false
  );

  insert into private.award_section_automation (
    organisation_id, batch_id, academic_period_id, calculation_run_id,
    status, processed_at, updated_at
  )
  select tb.organisation_id, tb.id, tb.academic_period_id,
         v_run.calculation_run_id, 'completed', now(), now()
  from public.training_batches tb
  where tb.id = p_batch_id
  on conflict (batch_id, academic_period_id) do update
    set calculation_run_id = excluded.calculation_run_id,
        status = 'completed',
        processed_at = excluded.processed_at,
        last_error = null,
        updated_at = excluded.updated_at;

  return query select v_run.calculation_run_id, v_run.result_count,
                      v_run.eligible_count, v_run.from_date, v_run.through_date;
end;
$function$;

-- Include award processing outcome in the scheduler's returned audit payload.
do $scheduler$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_catalog.pg_get_functiondef(
    'private.run_batch_session_state_automation(timestamp with time zone)'::regprocedure
  );
  v_old := E'  -- Calculate awards only for completed Sections whose non-cancelled sessions are all finalised.\n  perform private.run_completed_section_awards(p_at);';
  v_new := E'  -- Calculate awards only for completed Sections whose non-cancelled sessions are all finalised.\n  v_award_result := private.run_completed_section_awards(p_at);';
  if pg_catalog.strpos(v_def, '  v_award_result jsonb;') = 0 then
    v_old := E'declare\n  v_opened integer := 0;\n  v_closed integer := 0;\n  v_finalized integer := 0;\n  v_attendance_finalized integer := 0;';
    v_new := E'declare\n  v_opened integer := 0;\n  v_closed integer := 0;\n  v_finalized integer := 0;\n  v_attendance_finalized integer := 0;\n  v_award_result jsonb;';
    if pg_catalog.strpos(v_def, v_old) = 0 then
      raise exception 'Expected scheduler declaration block was not found.';
    end if;
    v_def := pg_catalog.replace(v_def, v_old, v_new);
  end if;
  v_old := E'  -- Calculate awards only for completed Sections whose non-cancelled sessions are all finalised.\n  perform private.run_completed_section_awards(p_at);';
  v_new := E'  -- Calculate awards only for completed Sections whose non-cancelled sessions are all finalised.\n  v_award_result := private.run_completed_section_awards(p_at);';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected award scheduler call was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);

  v_old := E'    ''attendance_records_finalized'', v_attendance_finalized,\n    ''ran_at'', p_at';
  v_new := E'    ''attendance_records_finalized'', v_attendance_finalized,\n    ''award_automation'', v_award_result,\n    ''ran_at'', p_at';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected scheduler result payload was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);
  execute v_def;
end;
$scheduler$;
