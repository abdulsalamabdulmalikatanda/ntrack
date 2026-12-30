CREATE OR REPLACE FUNCTION public.calculate_shift_attendance_awards(p_award_period_id uuid)
 RETURNS TABLE(calculation_run_id uuid, result_count integer, winner_count integer, from_date date, through_date date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_actor uuid := (select auth.uid());
 v_profile public.profiles%rowtype;
 v_period public.attendance_award_periods%rowtype;
 v_org public.organisations%rowtype;
 v_run uuid;
 v_count integer;
 v_winners integer;
begin
 select * into v_profile from public.profiles where id=v_actor and is_active and deleted_at is null;
 if v_actor is null or not found or v_profile.role not in ('admin','super_admin') then
   raise exception 'Only active Admins and Super Admins can calculate attendance awards.' using errcode='42501';
 end if;
 select * into v_period from public.attendance_award_periods where id=p_award_period_id;
 if not found or (v_profile.role='admin' and v_period.organisation_id<>v_profile.organisation_id) then
   raise exception 'Award period not found or access denied.' using errcode='42501';
 end if;
 select * into v_org from public.organisations where id=v_period.organisation_id;
 if (now() at time zone v_org.timezone)::date <= v_period.ends_on then
   raise exception 'This award period has not ended yet. Rankings can be calculated after %.',v_period.ends_on using errcode='22023';
 end if;
 if exists(select 1 from public.attendance_award_runs where award_period_id=v_period.id) then
   raise exception 'This award period has already been calculated. Existing results are preserved; create a new period for another cycle.' using errcode='23505';
 end if;
 insert into public.attendance_award_runs(organisation_id,award_period_id,from_date,through_date,criteria_snapshot,calculated_by)
 values(v_period.organisation_id,v_period.id,v_period.starts_on,v_period.ends_on,
   jsonb_build_object('ranking','attendance_percentage_desc,on_time_percentage_desc,weekly_consistency_desc',
     'minimum_expected_shifts',v_period.minimum_expected_shifts,
     'shift_schedule_snapshot',v_period.shift_schedule_snapshot),v_actor)
 returning id into v_run;

 with shift_config as (
   select (x->>'shift_id')::uuid shift_id,
     array(select jsonb_array_elements_text(x->'operating_days')::smallint) operating_days,
     (x->>'start_time')::time start_time
   from jsonb_array_elements(v_period.shift_schedule_snapshot) x
   where x->'operating_days' is not null and x->>'start_time' is not null
 ), expected as (
   select a.student_profile_id,s.id shift_id,d::date attendance_date
   from public.student_shift_assignments a
   join public.training_shifts s on s.id=a.shift_id and s.organisation_id=a.organisation_id
   join shift_config cfg on cfg.shift_id=s.id
   cross join public.organisations o
   cross join lateral generate_series(v_period.starts_on::timestamp,v_period.ends_on::timestamp,interval '1 day') d
   where o.id=a.organisation_id and a.organisation_id=v_period.organisation_id
     and extract(isodow from d)::smallint=any(cfg.operating_days)
     and (d::date + cfg.start_time) at time zone o.timezone >= a.assigned_at
     and (a.ended_at is null or (d::date + cfg.start_time) at time zone o.timezone < a.ended_at)
     and not exists(select 1 from public.attendance_shift_closures c
       where c.organisation_id=a.organisation_id and c.shift_id=s.id and c.closure_date=d::date)
     and exists(select 1 from public.profiles p join public.student_profiles sp on sp.profile_id=p.id
       where p.id=a.student_profile_id and p.organisation_id=a.organisation_id and p.role='student'
         and p.is_active and p.approval_status='approved' and p.deleted_at is null and sp.status='active')
 ), attendance_rows as (
   select e.student_profile_id,e.attendance_date,
     case when ar.attendance_status='excused' then false else true end counts_as_expected,
     coalesce(ar.attendance_status,'absent') attendance_status
   from expected e
   left join public.shift_attendance_records ar
     on ar.organisation_id=v_period.organisation_id and ar.student_profile_id=e.student_profile_id
     and ar.shift_id=e.shift_id and ar.attendance_date=e.attendance_date
 ), per_student as (
   select student_profile_id,
     count(*) filter(where counts_as_expected)::integer expected_count,
     count(*) filter(where attendance_status='present')::integer present_count,
     count(*) filter(where attendance_status='late')::integer late_count,
     count(*) filter(where attendance_status='absent' and counts_as_expected)::integer absent_count,
     count(*) filter(where attendance_status='excused')::integer excused_count,
     count(*) filter(where attendance_status in ('present','late'))::integer attended_count,
     count(*) filter(where attendance_status='present')::integer on_time_count
   from attendance_rows group by student_profile_id
 ), weekly as (
   select student_profile_id,date_trunc('week',attendance_date)::date week_start,
     count(*) filter(where counts_as_expected)::integer expected_week,
     count(*) filter(where counts_as_expected and attendance_status in ('present','late'))::integer attended_week
   from attendance_rows group by student_profile_id,date_trunc('week',attendance_date)::date
 ), weekly_score as (
   select student_profile_id,
     round(100.0*count(*) filter(where expected_week>0 and attended_week::numeric/expected_week>=0.8)/nullif(count(*) filter(where expected_week>0),0),2) consistency_pct
   from weekly group by student_profile_id
 ), scored as (
   select ps.*,
     case when expected_count=0 then 0 else round(attended_count::numeric/expected_count*100,2) end attendance_pct,
     case when attended_count=0 then 0 else round(on_time_count::numeric/attended_count*100,2) end on_time_pct,
     coalesce(ws.consistency_pct,0) consistency_pct
   from per_student ps left join weekly_score ws using(student_profile_id)
 ), ranked as (
   select s.*,rank() over(order by attendance_pct desc,on_time_pct desc,consistency_pct desc)::integer position
   from scored s where expected_count>=v_period.minimum_expected_shifts
 )
 insert into public.attendance_award_results(
   organisation_id,calculation_run_id,student_profile_id,expected_shift_count,
   present_count,late_count,absent_count,excused_count,attendance_percentage,
   on_time_percentage,consistency_percentage,rank_position,is_winner
 )
 select v_period.organisation_id,v_run,r.student_profile_id,r.expected_count,
   r.present_count,r.late_count,r.absent_count,r.excused_count,
   r.attendance_pct,r.on_time_pct,r.consistency_pct,r.position,r.position<=3
 from ranked r;
 get diagnostics v_count=row_count;
 select count(*) into v_winners from public.attendance_award_results where attendance_award_results.calculation_run_id=v_run and is_winner;
 update public.attendance_award_runs set result_count=v_count where id=v_run;
 update public.attendance_award_periods set status='ready_for_review' where id=v_period.id;
 return query select v_run,v_count,v_winners,v_period.starts_on,v_period.ends_on;
end;
$function$

grant execute on function public.calculate_shift_attendance_awards(uuid) to authenticated;
