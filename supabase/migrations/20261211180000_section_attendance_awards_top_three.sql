-- System-calculated top-three attendance awards per Section and academic period.
alter table public.award_eligibility add column if not exists rank_position smallint;
alter table public.award_eligibility drop constraint if exists award_eligibility_rank_position_check;
alter table public.award_eligibility add constraint award_eligibility_rank_position_check
  check (rank_position is null or rank_position between 1 and 3);

create or replace function public.calculate_section_attendance_awards(p_batch_id uuid,p_academic_period_id uuid)
returns table(calculation_run_id uuid,result_count integer,eligible_count integer,from_date date,through_date date)
language plpgsql security definer set search_path=''
as $$
declare
  v_actor uuid := (select auth.uid()); v_role text; v_org uuid; v_course uuid;
  v_section_period uuid; v_from date; v_through date; v_criteria_id uuid;
  v_run_id uuid; v_count integer := 0; v_winners integer := 0;
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can calculate Section awards.' using errcode='42501';
  end if;
  select tb.organisation_id,tb.course_id,tb.academic_period_id into v_org,v_course,v_section_period
  from public.training_batches tb where tb.id=p_batch_id and tb.status in ('active','completed');
  if v_org is null or v_section_period is distinct from p_academic_period_id
     or not private.can_manage_batch_attendance(v_org,p_batch_id) then
    raise exception 'Section or academic period not found, or access denied.' using errcode='42501';
  end if;
  select ap.starts_on,ap.ends_on into v_from,v_through from public.academic_periods ap
  where ap.id=p_academic_period_id and ap.organisation_id=v_org;
  if v_from is null or v_through is null then
    raise exception 'The selected academic period must have a start and end date.' using errcode='22023';
  end if;

  insert into public.award_criteria(organisation_id,course_id,batch_id,academic_period_id,award_name,description,
    calculation_mode,minimum_attendance_percentage,maximum_late_count,maximum_absence_count,excused_counts_as_present,is_active,created_by)
  values(v_org,v_course,p_batch_id,p_academic_period_id,'Section Attendance Awards',
    'System-calculated top three attendance awards for this Section and academic period.',
    'academic_period',0,null,null,false,true,v_actor)
  returning id into v_criteria_id;

  insert into public.award_calculation_runs(organisation_id,award_criteria_id,criteria_snapshot,from_date,through_date,calculated_by)
  values(v_org,v_criteria_id,jsonb_build_object(
    'award_mode','section_top_three',
    'ranking','attendance_percentage_desc,late_count_asc,absence_count_asc,attendance_total_desc,student_name_asc',
    'minimum_sessions',1,'excused_records','excluded_from_attendance_percentage_denominator',
    'positions',jsonb_build_array(
      jsonb_build_object('rank',1,'title','Outstanding Attendance Award'),
      jsonb_build_object('rank',2,'title','Excellent Attendance Award'),
      jsonb_build_object('rank',3,'title','Consistent Attendance Award')
    )),v_from,v_through,v_actor) returning id into v_run_id;

  with enrolled as (
    select distinct be.student_profile_id from public.batch_enrolments be
    where be.organisation_id=v_org and be.batch_id=p_batch_id and be.course_id=v_course
      and be.status='active' and be.starts_on<=v_through and (be.ends_on is null or be.ends_on>=v_from)
  ), counts as (
    select e.student_profile_id,p.full_name,sp.student_number,count(ar.id)::integer total,
      count(ar.id) filter(where ar.attendance_status='present')::integer present,
      count(ar.id) filter(where ar.attendance_status='late')::integer late,
      count(ar.id) filter(where ar.attendance_status='absent')::integer absent,
      count(ar.id) filter(where ar.attendance_status='excused')::integer excused
    from enrolled e join public.profiles p on p.id=e.student_profile_id
    join public.student_profiles sp on sp.profile_id=e.student_profile_id
    left join public.attendance_records ar on ar.student_profile_id=e.student_profile_id
      and ar.batch_id=p_batch_id and ar.organisation_id=v_org and ar.finalized_at is not null
      and exists(select 1 from public.batch_sessions bs where bs.id=ar.session_id
        and bs.session_date between v_from and v_through and bs.status<>'cancelled'
        and bs.attendance_finalized_at is not null)
    group by e.student_profile_id,p.full_name,sp.student_number
  ), scored as (
    select c.*,(c.present+c.late+c.absent)::integer scored_total,
      case when c.present+c.late+c.absent=0 then 0::numeric
      else round(((c.present+c.late)::numeric/(c.present+c.late+c.absent)::numeric)*100,2) end attendance_pct
    from counts c where c.total>0
  ), ranked as (
    select s.*,row_number() over(order by s.attendance_pct desc,s.late asc,s.absent asc,
      s.total desc,lower(s.full_name) asc,s.student_profile_id)::smallint position from scored s
  )
  insert into public.award_eligibility(organisation_id,calculation_run_id,student_profile_id,attendance_total,
    present_count,late_count,absent_count,excused_count,attendance_percentage,is_eligible,rank_position)
  select v_org,v_run_id,r.student_profile_id,r.total,r.present,r.late,r.absent,r.excused,
    r.attendance_pct,r.position<=3,case when r.position<=3 then r.position else null end from ranked r;
  get diagnostics v_count=row_count;
  select count(*)::integer into v_winners from public.award_eligibility ae
    where ae.calculation_run_id=v_run_id and ae.is_eligible=true;
  update public.award_calculation_runs set result_count=v_count where id=v_run_id;
  return query select v_run_id,v_count,v_winners,v_from,v_through;
end; $$;
revoke all on function public.calculate_section_attendance_awards(uuid,uuid) from public,anon;
grant execute on function public.calculate_section_attendance_awards(uuid,uuid) to authenticated;

drop function if exists public.list_award_eligibility(uuid);
create function public.list_award_eligibility(p_calculation_run_id uuid)
returns table(eligibility_id uuid,student_profile_id uuid,student_number text,student_name text,
  attendance_total integer,present_count integer,late_count integer,absent_count integer,excused_count integer,
  attendance_percentage numeric,is_eligible boolean,review_status text,review_reason text,
  certificate_id uuid,certificate_number text,certificate_status text,rank_position smallint)
language plpgsql security definer set search_path=''
as $$
declare v_role text; v_org uuid; v_batch uuid;
begin
  select p.role into v_role from public.profiles p where p.id=(select auth.uid()) and p.is_active=true;
  select c.organisation_id,c.batch_id into v_org,v_batch from public.award_calculation_runs r
    join public.award_criteria c on c.id=r.award_criteria_id where r.id=p_calculation_run_id;
  if v_org is null or v_role not in ('admin','super_admin')
    or not private.can_manage_batch_attendance(v_org,v_batch) then
    raise exception 'Award calculation not found or access denied.' using errcode='42501';
  end if;
  return query select ae.id,ae.student_profile_id,sp.student_number,p.full_name,ae.attendance_total,
    ae.present_count,ae.late_count,ae.absent_count,ae.excused_count,ae.attendance_percentage,ae.is_eligible,
    ae.review_status,ae.review_reason,c.id,c.certificate_number,c.status,ae.rank_position
  from public.award_eligibility ae join public.student_profiles sp on sp.profile_id=ae.student_profile_id
  join public.profiles p on p.id=sp.profile_id left join public.certificates c on c.award_eligibility_id=ae.id
  where ae.calculation_run_id=p_calculation_run_id
  order by ae.rank_position nulls last,ae.attendance_percentage desc,ae.late_count,ae.absent_count,p.full_name;
end; $$;
revoke all on function public.list_award_eligibility(uuid) from public,anon;
grant execute on function public.list_award_eligibility(uuid) to authenticated;

create or replace function public.review_award_eligibility(p_eligibility_id uuid,p_review_status text,p_reason text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_actor uuid := (select auth.uid()); v_role text; v_org uuid; v_batch uuid;
  v_eligible boolean; v_position smallint; v_existing_status text;
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can approve award winners.' using errcode='42501';
  end if;
  if p_review_status<>'approved' then
    raise exception 'Only approval of the system-ranked top three is supported.' using errcode='22023';
  end if;
  select c.organisation_id,c.batch_id,ae.is_eligible,ae.rank_position,ae.review_status
    into v_org,v_batch,v_eligible,v_position,v_existing_status
  from public.award_eligibility ae join public.award_calculation_runs r on r.id=ae.calculation_run_id
  join public.award_criteria c on c.id=r.award_criteria_id
  where ae.id=p_eligibility_id and r.criteria_snapshot->>'award_mode'='section_top_three';
  if v_org is null or not private.can_manage_batch_attendance(v_org,v_batch) then
    raise exception 'Award winner not found or access denied.' using errcode='42501';
  end if;
  if not v_eligible or v_position not between 1 and 3 then
    raise exception 'Only the calculated top three students can be approved.' using errcode='22023';
  end if;
  if v_existing_status<>'pending' then raise exception 'This award has already been reviewed.' using errcode='22023'; end if;
  update public.award_eligibility set review_status='approved',review_reason=null,reviewed_by=v_actor,reviewed_at=now()
    where id=p_eligibility_id;
end; $$;
revoke all on function public.review_award_eligibility(uuid,text,text) from public,anon;
grant execute on function public.review_award_eligibility(uuid,text,text) to authenticated;

create or replace function public.issue_award_certificate(p_eligibility_id uuid,p_signatory_name text,p_signatory_designation text)
returns table(certificate_id uuid,certificate_number text,certificate_title text,issued_at timestamptz,attendance_percentage numeric)
language plpgsql security definer set search_path=''
as $$
declare v_actor uuid := (select auth.uid()); v_role text; v_eligibility public.award_eligibility%rowtype;
  v_run public.award_calculation_runs%rowtype; v_criteria public.award_criteria%rowtype;
  v_student_name text; v_student_number text; v_course_code text; v_course_title text;
  v_section_name text; v_period_name text; v_org_name text; v_certificate_id uuid;
  v_number text; v_title text; v_snapshot jsonb; v_issued_at timestamptz := now();
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can issue certificates.' using errcode='42501';
  end if;
  if nullif(btrim(p_signatory_name),'') is null or nullif(btrim(p_signatory_designation),'') is null then
    raise exception 'Enter the authorised signatory name and designation.' using errcode='22023';
  end if;
  select * into v_eligibility from public.award_eligibility ae where ae.id=p_eligibility_id;
  if not found or not v_eligibility.is_eligible or v_eligibility.review_status<>'approved'
    or v_eligibility.rank_position not between 1 and 3 then
    raise exception 'Only Admin-approved Section award winners can receive certificates.' using errcode='42501';
  end if;
  select * into v_run from public.award_calculation_runs r
    where r.id=v_eligibility.calculation_run_id and r.criteria_snapshot->>'award_mode'='section_top_three';
  if not found then raise exception 'This result is not a Section attendance award.' using errcode='22023'; end if;
  select * into v_criteria from public.award_criteria c where c.id=v_run.award_criteria_id;
  if not private.can_manage_batch_attendance(v_criteria.organisation_id,v_criteria.batch_id) then
    raise exception 'You are not authorised to issue a certificate for this Section.' using errcode='42501';
  end if;
  if exists(select 1 from public.certificates c where c.award_eligibility_id=v_eligibility.id) then
    raise exception 'A certificate has already been issued for this award.' using errcode='23505';
  end if;
  select p.full_name,sp.student_number into v_student_name,v_student_number
    from public.profiles p join public.student_profiles sp on sp.profile_id=p.id
    where p.id=v_eligibility.student_profile_id;
  select c.code,c.title,tb.display_name,o.name into v_course_code,v_course_title,v_section_name,v_org_name
    from public.courses c join public.training_batches tb on tb.course_id=c.id
    join public.organisations o on o.id=c.organisation_id
    where c.id=v_criteria.course_id and tb.id=v_criteria.batch_id;
  if v_criteria.academic_period_id is not null then
    select ap.name into v_period_name from public.academic_periods ap where ap.id=v_criteria.academic_period_id;
  end if;
  v_title:=case v_eligibility.rank_position when 1 then 'Outstanding Attendance Award'
    when 2 then 'Excellent Attendance Award' when 3 then 'Consistent Attendance Award' end;
  v_number:='NTL-CERT-'||to_char(v_issued_at,'YYYY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  v_snapshot:=jsonb_build_object('award_name',v_title,
    'description','Awarded for outstanding attendance and punctuality within the Section.',
    'student_name',v_student_name,'student_number',v_student_number,'course_code',v_course_code,
    'course_title',v_course_title,'section_name',v_section_name,'institution_name',v_org_name,
    'issuer_name','Ntells','academic_period_name',v_period_name,'from_date',v_run.from_date,
    'through_date',v_run.through_date,'attendance_percentage',v_eligibility.attendance_percentage,
    'attendance_total',v_eligibility.attendance_total,'present_count',v_eligibility.present_count,
    'late_count',v_eligibility.late_count,'absent_count',v_eligibility.absent_count,
    'excused_count',v_eligibility.excused_count,'rank_position',v_eligibility.rank_position,
    'signatory_name',btrim(p_signatory_name),'signatory_designation',btrim(p_signatory_designation),
    'template_key','ontells-classic','criteria_snapshot',v_run.criteria_snapshot);
  insert into public.certificates(organisation_id,student_profile_id,course_id,batch_id,certificate_number,status,
    issued_at,issued_by,attendance_percentage,criteria_snapshot,award_eligibility_id,award_criteria_id,
    calculation_run_id,academic_period_id,certificate_title,signatory_name,signatory_designation,template_key)
  values(v_criteria.organisation_id,v_eligibility.student_profile_id,v_criteria.course_id,v_criteria.batch_id,
    v_number,'issued',v_issued_at,v_actor,v_eligibility.attendance_percentage,v_snapshot,v_eligibility.id,
    v_criteria.id,v_run.id,v_criteria.academic_period_id,v_title,btrim(p_signatory_name),
    btrim(p_signatory_designation),'ontells-classic') returning id into v_certificate_id;
  return query select v_certificate_id,v_number,v_title,v_issued_at,v_eligibility.attendance_percentage;
end; $$;
revoke all on function public.issue_award_certificate(uuid,text,text) from public,anon;
grant execute on function public.issue_award_certificate(uuid,text,text) to authenticated;

create or replace function public.approve_and_issue_section_award(p_eligibility_id uuid,p_signatory_name text,p_signatory_designation text)
returns table(certificate_id uuid,certificate_number text,certificate_title text,issued_at timestamptz,attendance_percentage numeric)
language plpgsql security invoker set search_path=''
as $$
begin
  perform public.review_award_eligibility(p_eligibility_id,'approved',null);
  return query select * from public.issue_award_certificate(p_eligibility_id,p_signatory_name,p_signatory_designation);
end; $$;
revoke all on function public.approve_and_issue_section_award(uuid,text,text) from public,anon;
grant execute on function public.approve_and_issue_section_award(uuid,text,text) to authenticated;
