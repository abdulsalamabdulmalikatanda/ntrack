-- Automate Section attendance awards after completion and attendance finalisation.
-- System-generated calculations are explicitly unattributed to a human Admin.

alter table public.award_criteria alter column created_by drop not null;
alter table public.award_calculation_runs alter column calculated_by drop not null;

create table if not exists private.award_section_automation (
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  batch_id uuid not null references public.training_batches(id) on delete restrict,
  academic_period_id uuid not null references public.academic_periods(id) on delete restrict,
  calculation_run_id uuid null references public.award_calculation_runs(id) on delete restrict,
  status text not null default 'processing'
    check (status in ('processing','completed','failed')),
  processed_at timestamptz null,
  last_error text null,
  updated_at timestamptz not null default now(),
  primary key (batch_id, academic_period_id)
);

revoke all on table private.award_section_automation from public, anon, authenticated;

do $migration$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_catalog.pg_get_functiondef(
    'public.calculate_section_attendance_awards(uuid,uuid)'::regprocedure
  );

  v_old := 'CREATE OR REPLACE FUNCTION public.calculate_section_attendance_awards(p_batch_id uuid, p_academic_period_id uuid)';
  v_new := 'CREATE OR REPLACE FUNCTION private.calculate_section_attendance_awards_internal(p_batch_id uuid, p_academic_period_id uuid, p_actor uuid, p_system boolean)';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected Section awards function signature was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);

  v_old := 'v_actor uuid := (select auth.uid());';
  v_new := 'v_actor uuid := p_actor;';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected award actor declaration was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);

  v_old := E'if v_actor is null or v_role not in (''admin'',''super_admin'') then';
  v_new := E'if not p_system and (v_actor is null or v_role not in (''admin'',''super_admin'')) then';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected Admin role guard was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);

  v_old := 'or not private.can_manage_batch_attendance(v_org, p_batch_id) then';
  v_new := 'or (not p_system and not private.can_manage_batch_attendance(v_org, p_batch_id)) then';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected Section access guard was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);

  v_old := 'where tb.id = p_batch_id and tb.status in (''active'',''completed'');';
  v_new := 'where tb.id = p_batch_id and tb.status = ''completed'';';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected Section status filter was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);

  execute v_def;
end;
$migration$;

revoke all on function private.calculate_section_attendance_awards_internal(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.calculate_section_attendance_awards_internal(uuid,uuid,uuid,boolean) to postgres, service_role, supabase_admin;

-- Preserve existing Admin-generated Section calculations instead of recalculating them.
insert into private.award_section_automation (
  organisation_id, batch_id, academic_period_id, calculation_run_id,
  status, processed_at, updated_at
)
select distinct on (c.batch_id, c.academic_period_id)
       c.organisation_id, c.batch_id, c.academic_period_id, r.id,
       'completed', r.calculated_at, now()
from public.award_calculation_runs r
join public.award_criteria c on c.id = r.award_criteria_id
join public.training_batches tb on tb.id = c.batch_id
where c.award_name = 'Section Attendance Awards'
  and c.academic_period_id is not null
  and tb.status = 'completed'
order by c.batch_id, c.academic_period_id, r.calculated_at desc
on conflict (batch_id, academic_period_id) do nothing;

create or replace function private.run_completed_section_awards(p_at timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_section record;
  v_claimed uuid;
  v_run record;
  v_processed integer := 0;
  v_failed integer := 0;
begin
  if p_at is null then
    raise exception 'A valid timestamp is required.' using errcode = '22023';
  end if;

  for v_section in
    select tb.id, tb.organisation_id, tb.academic_period_id,
           coalesce(tb.starts_on, ap.starts_on) as starts_on,
           coalesce(tb.ends_on, ap.ends_on) as ends_on
    from public.training_batches tb
    join public.academic_periods ap
      on ap.id = tb.academic_period_id and ap.organisation_id = tb.organisation_id
    where tb.status = 'completed'
      and coalesce(tb.starts_on, ap.starts_on) is not null
      and coalesce(tb.ends_on, ap.ends_on) is not null
      and exists (
        select 1 from public.batch_sessions bs
        where bs.batch_id = tb.id
          and bs.session_date between coalesce(tb.starts_on, ap.starts_on)
                                  and coalesce(tb.ends_on, ap.ends_on)
          and bs.status <> 'cancelled'
      )
      and not exists (
        select 1 from public.batch_sessions bs
        where bs.batch_id = tb.id
          and bs.session_date between coalesce(tb.starts_on, ap.starts_on)
                                  and coalesce(tb.ends_on, ap.ends_on)
          and bs.status <> 'cancelled'
          and bs.attendance_finalized_at is null
      )
    order by tb.id
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_section.id::text, 0)
    );

    insert into private.award_section_automation (
      organisation_id, batch_id, academic_period_id, status, updated_at
    )
    values (
      v_section.organisation_id, v_section.id, v_section.academic_period_id,
      'processing', p_at
    )
    on conflict (batch_id, academic_period_id) do update
      set status = 'processing', last_error = null, updated_at = excluded.updated_at
      where private.award_section_automation.status = 'failed'
         or (private.award_section_automation.status = 'processing'
             and private.award_section_automation.updated_at < p_at - interval '10 minutes')
    returning batch_id into v_claimed;

    if v_claimed is null then
      continue;
    end if;

    begin
      select * into v_run
      from private.calculate_section_attendance_awards_internal(
        v_section.id, v_section.academic_period_id, null, true
      );

      update private.award_section_automation
      set calculation_run_id = v_run.calculation_run_id,
          status = 'completed',
          processed_at = p_at,
          last_error = null,
          updated_at = p_at
      where batch_id = v_section.id
        and academic_period_id = v_section.academic_period_id;

      v_processed := v_processed + 1;
    exception when others then
      update private.award_section_automation
      set status = 'failed',
          last_error = left(sqlerrm, 2000),
          updated_at = p_at
      where batch_id = v_section.id
        and academic_period_id = v_section.academic_period_id;

      v_failed := v_failed + 1;
    end;
  end loop;

  return pg_catalog.jsonb_build_object(
    'processed_count', v_processed,
    'failed_count', v_failed,
    'ran_at', p_at
  );
end;
$function$;

revoke all on function private.run_completed_section_awards(timestamptz) from public, anon, authenticated;
grant execute on function private.run_completed_section_awards(timestamptz) to postgres, service_role, supabase_admin;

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
  v_run record;
begin
  select p.role into v_role
  from public.profiles p
  where p.id = v_actor and p.is_active = true;

  if v_actor is null or v_role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can access Section awards.'
      using errcode = '42501';
  end if;

  select tb.organisation_id, tb.academic_period_id
    into v_org, v_period
  from public.training_batches tb
  where tb.id = p_batch_id and tb.status = 'completed';

  if v_org is null
     or v_period is distinct from p_academic_period_id
     or not private.can_manage_batch_attendance(v_org, p_batch_id) then
    raise exception 'Completed Section not found, or access denied.'
      using errcode = '42501';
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

revoke all on function public.calculate_section_attendance_awards(uuid,uuid) from public, anon;
grant execute on function public.calculate_section_attendance_awards(uuid,uuid) to authenticated, service_role;

-- Keep the existing one-minute attendance scheduler and run awards only after
-- session and attendance finalisation have completed in that same cycle.
do $scheduler$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_catalog.pg_get_functiondef(
    'private.run_batch_session_state_automation(timestamp with time zone)'::regprocedure
  );

  v_old := E'  v_attendance_finalized := private.refresh_attendance_states(p_at);\n\n  return pg_catalog.jsonb_build_object(';
  v_new := E'  v_attendance_finalized := private.refresh_attendance_states(p_at);\n\n  -- Calculate awards only for completed Sections whose non-cancelled sessions are all finalised.\n  perform private.run_completed_section_awards(p_at);\n\n  return pg_catalog.jsonb_build_object(';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected attendance scheduler insertion point was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);
  execute v_def;
end;
$scheduler$;
