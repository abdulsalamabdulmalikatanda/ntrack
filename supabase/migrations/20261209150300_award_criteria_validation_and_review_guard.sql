alter table public.award_criteria add constraint award_criteria_requires_rule_check
check (minimum_attendance_percentage is not null or maximum_late_count is not null or maximum_absence_count is not null);

create or replace function public.calculate_award_eligibility(p_award_criteria_id uuid)
returns table(calculation_run_id uuid,result_count integer,eligible_count integer,from_date date,through_date date)
language plpgsql security invoker set search_path=''
as $function$
declare
  v_actor uuid := (select auth.uid()); v_role text; v_criteria public.award_criteria%rowtype;
  v_from date; v_through date; v_run_id uuid; v_count integer; v_eligible integer; v_section_period uuid;
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('admin','super_admin') then raise exception 'Only active Admins and Super Admins can calculate award eligibility.' using errcode='42501'; end if;
  select * into v_criteria from public.award_criteria c where c.id=p_award_criteria_id and c.is_active=true;
  if not found or not private.can_manage_batch_attendance(v_criteria.organisation_id,v_criteria.batch_id) then raise exception 'Award criteria not found or access denied.' using errcode='42501'; end if;
  select tb.academic_period_id into v_section_period from public.training_batches tb where tb.id=v_criteria.batch_id and tb.organisation_id=v_criteria.organisation_id;
  if v_criteria.calculation_mode='academic_period' then
    if v_section_period is not null and v_section_period is distinct from v_criteria.academic_period_id then raise exception 'The selected academic period does not match this Section.' using errcode='22023'; end if;
    select ap.starts_on,ap.ends_on into v_from,v_through from public.academic_periods ap where ap.id=v_criteria.academic_period_id and ap.organisation_id=v_criteria.organisation_id;
    if v_from is null or v_through is null then raise exception 'The selected academic period must have both a start and end date.' using errcode='22023'; end if;
  else v_from:=v_criteria.custom_from_date; v_through:=v_criteria.custom_through_date; end if;
  insert into public.award_calculation_runs(organisation_id,award_criteria_id,criteria_snapshot,from_date,through_date,calculated_by)
  values(v_criteria.organisation_id,v_criteria.id,jsonb_build_object('award_name',v_criteria.award_name,'description',v_criteria.description,
    'minimum_attendance_percentage',v_criteria.minimum_attendance_percentage,'maximum_late_count',v_criteria.maximum_late_count,
    'maximum_absence_count',v_criteria.maximum_absence_count,'excused_counts_as_present',v_criteria.excused_counts_as_present,
    'calculation_mode',v_criteria.calculation_mode,'academic_period_id',v_criteria.academic_period_id),v_from,v_through,v_actor)
  returning id into v_run_id;
  insert into public.award_eligibility(organisation_id,calculation_run_id,student_profile_id,attendance_total,present_count,late_count,absent_count,excused_count,attendance_percentage,is_eligible)
  with enrolled as (
    select distinct be.student_profile_id from public.batch_enrolments be where be.organisation_id=v_criteria.organisation_id
      and be.batch_id=v_criteria.batch_id and be.course_id=v_criteria.course_id and be.status='active'
      and be.starts_on<=v_through and (be.ends_on is null or be.ends_on>=v_from)
  ), counts as (
    select e.student_profile_id,count(ar.id)::integer total,count(ar.id) filter(where ar.attendance_status='present')::integer present,
      count(ar.id) filter(where ar.attendance_status='late')::integer late,count(ar.id) filter(where ar.attendance_status='absent')::integer absent,
      count(ar.id) filter(where ar.attendance_status='excused')::integer excused
    from enrolled e left join public.attendance_records ar on ar.student_profile_id=e.student_profile_id and ar.batch_id=v_criteria.batch_id
      and ar.organisation_id=v_criteria.organisation_id and ar.finalized_at is not null
      and exists(select 1 from public.batch_sessions bs where bs.id=ar.session_id and bs.session_date between v_from and v_through
        and bs.status<>'cancelled' and bs.attendance_finalized_at is not null)
    group by e.student_profile_id
  )
  select v_criteria.organisation_id,v_run_id,c.student_profile_id,c.total,c.present,c.late,c.absent,c.excused,
    case when c.total=0 then 0 else round(((c.present+c.late+case when v_criteria.excused_counts_as_present then c.excused else 0 end)::numeric/c.total)*100,2) end,
    c.total>0 and (v_criteria.minimum_attendance_percentage is null or ((c.present+c.late+case when v_criteria.excused_counts_as_present then c.excused else 0 end)::numeric/c.total*100)>=v_criteria.minimum_attendance_percentage)
      and (v_criteria.maximum_late_count is null or c.late<=v_criteria.maximum_late_count)
      and (v_criteria.maximum_absence_count is null or c.absent<=v_criteria.maximum_absence_count)
  from counts c;
  get diagnostics v_count=row_count;
  select count(*)::integer into v_eligible from public.award_eligibility ae where ae.calculation_run_id=v_run_id and ae.is_eligible;
  update public.award_calculation_runs set result_count=v_count where id=v_run_id;
  return query select v_run_id,v_count,v_eligible,v_from,v_through;
end;
$function$;

create or replace function public.review_award_eligibility(p_eligibility_id uuid,p_review_status text,p_reason text default null)
returns void language plpgsql security invoker set search_path=''
as $function$
declare v_actor uuid := (select auth.uid()); v_role text; v_org uuid; v_batch uuid; v_eligible boolean; v_existing_status text;
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_role not in ('admin','super_admin') then raise exception 'Only active Admins and Super Admins can review award eligibility.' using errcode='42501'; end if;
  if p_review_status is distinct from 'approved' and p_review_status is distinct from 'excluded' then raise exception 'Review status must be approved or excluded.' using errcode='22023'; end if;
  if p_review_status='excluded' and nullif(btrim(p_reason),'') is null then raise exception 'Provide a reason when excluding an eligible student.' using errcode='22023'; end if;
  select c.organisation_id,c.batch_id,ae.is_eligible,ae.review_status into v_org,v_batch,v_eligible,v_existing_status
  from public.award_eligibility ae join public.award_calculation_runs r on r.id=ae.calculation_run_id join public.award_criteria c on c.id=r.award_criteria_id where ae.id=p_eligibility_id;
  if v_org is null or not private.can_manage_batch_attendance(v_org,v_batch) then raise exception 'Award eligibility row not found or access denied.' using errcode='42501'; end if;
  if not v_eligible then raise exception 'Only eligible students can be approved or excluded for issuance.' using errcode='22023'; end if;
  if v_existing_status<>'pending' then raise exception 'This eligibility result has already been reviewed. Recalculate to start a new review.' using errcode='22023'; end if;
  update public.award_eligibility set review_status=p_review_status,review_reason=nullif(btrim(p_reason),''),reviewed_by=v_actor,reviewed_at=now() where id=p_eligibility_id;
end;
$function$;
revoke all on function public.review_award_eligibility(uuid,text,text) from public,anon;
grant execute on function public.review_award_eligibility(uuid,text,text) to authenticated;