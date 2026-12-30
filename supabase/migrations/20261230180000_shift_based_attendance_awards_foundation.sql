-- NTrack shift-based attendance award foundation. Legacy course award records remain intact.
create table if not exists public.attendance_award_settings (
 organisation_id uuid primary key references public.organisations(id) on delete cascade,
 period_months smallint not null default 2 check(period_months in (1,2,3,4,6)),
 minimum_expected_shifts integer not null default 10 check(minimum_expected_shifts between 1 and 366),
 updated_by uuid references public.profiles(id), updated_at timestamptz not null default now()
);
create table if not exists public.attendance_award_periods (
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 name text not null, starts_on date not null, ends_on date not null,
 period_months smallint not null check(period_months in (1,2,3,4,6)),
 minimum_expected_shifts integer not null check(minimum_expected_shifts>=1),
 status text not null default 'scheduled' check(status in ('scheduled','active','ready_for_review','closed')),
 shift_schedule_snapshot jsonb not null default '[]'::jsonb,
 created_by uuid references public.profiles(id), created_at timestamptz not null default now(), closed_at timestamptz,
 check(ends_on>=starts_on), unique(organisation_id,starts_on,ends_on)
);
create index if not exists attendance_award_periods_org_dates_idx on public.attendance_award_periods(organisation_id,starts_on desc,ends_on desc);
create table if not exists public.attendance_shift_closures (
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 shift_id uuid not null references public.training_shifts(id) on delete cascade,
 closure_date date not null, reason text not null, created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now(), unique(organisation_id,shift_id,closure_date)
);
create table if not exists public.attendance_award_runs (
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 award_period_id uuid not null references public.attendance_award_periods(id) on delete restrict,
 from_date date not null, through_date date not null, criteria_snapshot jsonb not null default '{}'::jsonb,
 result_count integer not null default 0, calculated_by uuid references public.profiles(id), calculated_at timestamptz not null default now()
);
create index if not exists attendance_award_runs_period_idx on public.attendance_award_runs(award_period_id,calculated_at desc);
create table if not exists public.attendance_award_results (
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.organisations(id) on delete cascade,
 calculation_run_id uuid not null references public.attendance_award_runs(id) on delete cascade,
 student_profile_id uuid not null references public.profiles(id) on delete restrict,
 expected_shift_count integer not null default 0, present_count integer not null default 0, late_count integer not null default 0,
 absent_count integer not null default 0, excused_count integer not null default 0,
 attendance_percentage numeric(5,2) not null default 0, on_time_percentage numeric(5,2) not null default 0,
 consistency_percentage numeric(5,2) not null default 0, rank_position integer, is_winner boolean not null default false,
 review_status text not null default 'pending' check(review_status in ('pending','approved','excluded')),
 review_reason text, reviewed_by uuid references public.profiles(id), reviewed_at timestamptz,
 created_at timestamptz not null default now(), unique(calculation_run_id,student_profile_id)
);
create index if not exists attendance_award_results_rank_idx on public.attendance_award_results(calculation_run_id,rank_position);
alter table public.certificates alter column course_id drop not null;
alter table public.certificates alter column batch_id drop not null;
alter table public.certificates add column if not exists attendance_award_period_id uuid references public.attendance_award_periods(id) on delete restrict,
 add column if not exists attendance_award_result_id uuid references public.attendance_award_results(id) on delete restrict;
create unique index if not exists certificates_attendance_award_result_uidx on public.certificates(attendance_award_result_id) where attendance_award_result_id is not null;
alter table public.attendance_award_settings enable row level security;
alter table public.attendance_award_periods enable row level security;
alter table public.attendance_shift_closures enable row level security;
alter table public.attendance_award_runs enable row level security;
alter table public.attendance_award_results enable row level security;
create policy attendance_award_settings_admin_access on public.attendance_award_settings for all to authenticated
 using(private.is_active_super_admin() or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=attendance_award_settings.organisation_id))
 with check(private.is_active_super_admin() or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=attendance_award_settings.organisation_id));
create policy attendance_award_periods_admin_access on public.attendance_award_periods for all to authenticated
 using(private.is_active_super_admin() or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=attendance_award_periods.organisation_id))
 with check(private.is_active_super_admin() or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=attendance_award_periods.organisation_id));
create policy attendance_shift_closures_admin_access on public.attendance_shift_closures for all to authenticated
 using(private.is_active_super_admin() or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=attendance_shift_closures.organisation_id))
 with check(private.is_active_super_admin() or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=attendance_shift_closures.organisation_id));
create policy attendance_award_runs_admin_read on public.attendance_award_runs for select to authenticated
 using(private.is_active_super_admin() or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=attendance_award_runs.organisation_id));
create policy attendance_award_results_admin_read on public.attendance_award_results for select to authenticated
 using(student_profile_id=(select auth.uid()) or private.is_active_super_admin() or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=attendance_award_results.organisation_id));
grant select,insert,update,delete on public.attendance_award_settings,public.attendance_award_periods,public.attendance_shift_closures to authenticated;
grant select on public.attendance_award_runs,public.attendance_award_results to authenticated;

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


CREATE OR REPLACE FUNCTION public.issue_shift_attendance_award_certificate(p_result_id uuid, p_signatory_name text, p_signatory_designation text)
 RETURNS TABLE(certificate_id uuid, certificate_number text, certificate_title text, issued_at timestamp with time zone, attendance_percentage numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_result public.attendance_award_results%rowtype;
  v_run public.attendance_award_runs%rowtype;
  v_period public.attendance_award_periods%rowtype;
  v_org public.organisations%rowtype;
  v_student public.profiles%rowtype;
  v_student_number text;
  v_title text;
  v_number text;
  v_issued timestamptz:=now();
  v_certificate uuid;
  v_snapshot jsonb;
begin
  select * into v_profile from public.profiles where id=v_actor and is_active and deleted_at is null;
  if v_actor is null or not found or v_profile.role not in ('admin','super_admin') then raise exception 'Only active Admins and Super Admins can issue certificates.' using errcode='42501'; end if;
  if nullif(btrim(p_signatory_name),'') is null or nullif(btrim(p_signatory_designation),'') is null then raise exception 'Enter the authorised signatory name and designation.' using errcode='22023'; end if;
  select * into v_result from public.attendance_award_results where id=p_result_id;
  if not found or not v_result.is_winner or v_result.review_status<>'approved' then raise exception 'Only approved attendance award winners can receive certificates.' using errcode='42501'; end if;
  if v_profile.role='admin' and v_result.organisation_id<>v_profile.organisation_id then raise exception 'Award result not found or access denied.' using errcode='42501'; end if;
  select * into v_run from public.attendance_award_runs where id=v_result.calculation_run_id;
  select * into v_period from public.attendance_award_periods where id=v_run.award_period_id;
  select * into v_org from public.organisations where id=v_result.organisation_id;
  select * into v_student from public.profiles where id=v_result.student_profile_id;
  select student_number into v_student_number from public.student_profiles where profile_id=v_result.student_profile_id;
  v_title:=case v_result.rank_position when 1 then 'Outstanding Attendance Award' when 2 then 'Excellent Attendance Award' else 'Consistent Attendance Award' end;
  v_number:='NTL-CERT-'||to_char(v_issued,'YYYY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  v_snapshot:=jsonb_build_object(
    'award_name',v_title,'description','Awarded for verified attendance, punctuality and consistency during the stated award period.',
    'student_name',v_student.full_name,'student_number',v_student_number,'institution_name',v_org.name,
    'period_name',v_period.name,'from_date',v_period.starts_on,'through_date',v_period.ends_on,
    'attendance_percentage',v_result.attendance_percentage,'on_time_percentage',v_result.on_time_percentage,
    'consistency_percentage',v_result.consistency_percentage,'expected_shift_count',v_result.expected_shift_count,
    'present_count',v_result.present_count,'late_count',v_result.late_count,'absent_count',v_result.absent_count,
    'excused_count',v_result.excused_count,'rank_position',v_result.rank_position,
    'signatory_name',btrim(p_signatory_name),'signatory_designation',btrim(p_signatory_designation),
    'award_mode','shift_attendance_period'
  );
  insert into public.certificates(
    organisation_id,student_profile_id,course_id,batch_id,certificate_number,status,issued_at,issued_by,
    attendance_percentage,criteria_snapshot,attendance_award_period_id,attendance_award_result_id,
    certificate_title,signatory_name,signatory_designation,template_key
  ) values(
    v_result.organisation_id,v_result.student_profile_id,null,null,v_number,'issued',v_issued,v_actor,
    v_result.attendance_percentage,v_snapshot,v_period.id,v_result.id,v_title,
    btrim(p_signatory_name),btrim(p_signatory_designation),'ontells-classic'
  ) returning id into v_certificate;
  return query select v_certificate,v_number,v_title,v_issued,v_result.attendance_percentage;
end;
$function$


CREATE OR REPLACE FUNCTION public.list_shift_attendance_award_results(p_calculation_run_id uuid)
 RETURNS TABLE(id uuid, student_profile_id uuid, student_name text, student_number text, expected_shift_count integer, present_count integer, late_count integer, absent_count integer, excused_count integer, attendance_percentage numeric, on_time_percentage numeric, consistency_percentage numeric, rank_position integer, is_winner boolean, review_status text, review_reason text, certificate_id uuid, certificate_number text, certificate_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_actor uuid := (select auth.uid());
 v_profile public.profiles%rowtype;
 v_run public.attendance_award_runs%rowtype;
begin
 select * into v_profile from public.profiles where id=v_actor and is_active and deleted_at is null;
 if v_actor is null or not found or v_profile.role not in ('admin','super_admin') then
   raise exception 'Only active Admins and Super Admins can view institution award results.' using errcode='42501';
 end if;
 select * into v_run from public.attendance_award_runs where id=p_calculation_run_id;
 if not found or (v_profile.role='admin' and v_run.organisation_id<>v_profile.organisation_id) then
   raise exception 'Award calculation not found or access denied.' using errcode='42501';
 end if;
 return query
 select r.id,r.student_profile_id,p.full_name,sp.student_number,
   r.expected_shift_count,r.present_count,r.late_count,r.absent_count,r.excused_count,
   r.attendance_percentage,r.on_time_percentage,r.consistency_percentage,
   r.rank_position,r.is_winner,r.review_status,r.review_reason,
   c.id,c.certificate_number,c.status
 from public.attendance_award_results r
 join public.profiles p on p.id=r.student_profile_id
 left join public.student_profiles sp on sp.profile_id=r.student_profile_id
 left join public.certificates c on c.attendance_award_result_id=r.id
 where r.calculation_run_id=p_calculation_run_id
 order by r.rank_position nulls last,p.full_name;
end;
$function$


CREATE OR REPLACE FUNCTION public.review_shift_attendance_award(p_result_id uuid, p_review_status text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_result public.attendance_award_results%rowtype;
begin
  select * into v_profile from public.profiles where id=v_actor and is_active and deleted_at is null;
  if v_actor is null or not found or v_profile.role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can review attendance awards.' using errcode='42501';
  end if;
  select * into v_result from public.attendance_award_results where id=p_result_id;
  if not found or (v_profile.role='admin' and v_result.organisation_id<>v_profile.organisation_id) then
    raise exception 'Award result not found or access denied.' using errcode='42501';
  end if;
  if not v_result.is_winner then raise exception 'Only top-three ranked students can be approved.' using errcode='22023'; end if;
  if p_review_status not in ('approved','excluded') then raise exception 'Choose approved or excluded.' using errcode='22023'; end if;
  if v_result.review_status<>'pending' then raise exception 'This result has already been reviewed.' using errcode='22023'; end if;
  if p_review_status='excluded' and nullif(btrim(p_reason),'') is null then raise exception 'Provide a reason for excluding this result.' using errcode='22023'; end if;
  update public.attendance_award_results set review_status=p_review_status,
    review_reason=nullif(btrim(p_reason),''),reviewed_by=v_actor,reviewed_at=now() where id=p_result_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.update_attendance_award_settings(p_period_months smallint, p_minimum_expected_shifts integer DEFAULT 10)
 RETURNS attendance_award_settings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_result public.attendance_award_settings%rowtype;
begin
  select * into v_profile from public.profiles where id=v_actor and is_active and deleted_at is null;
  if v_actor is null or not found or v_profile.role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can change award settings.' using errcode='42501';
  end if;
  if p_period_months not in (1,2,3,4,6) then
    raise exception 'Choose an award period of 1, 2, 3, 4 or 6 months.' using errcode='22023';
  end if;
  if p_minimum_expected_shifts < 1 or p_minimum_expected_shifts > 366 then
    raise exception 'Minimum expected shifts must be between 1 and 366.' using errcode='22023';
  end if;
  if v_profile.role='admin' then
    insert into public.attendance_award_settings(organisation_id,period_months,minimum_expected_shifts,updated_by)
    values(v_profile.organisation_id,p_period_months,p_minimum_expected_shifts,v_actor)
    on conflict(organisation_id) do update set
      period_months=excluded.period_months,
      minimum_expected_shifts=excluded.minimum_expected_shifts,
      updated_by=excluded.updated_by, updated_at=now()
    returning * into v_result;
  else
    -- Super Admin settings apply to the active institution context selected by their profile.
    if v_profile.organisation_id is null then
      raise exception 'Select an institution context before changing award settings.' using errcode='22023';
    end if;
    insert into public.attendance_award_settings(organisation_id,period_months,minimum_expected_shifts,updated_by)
    values(v_profile.organisation_id,p_period_months,p_minimum_expected_shifts,v_actor)
    on conflict(organisation_id) do update set
      period_months=excluded.period_months,
      minimum_expected_shifts=excluded.minimum_expected_shifts,
      updated_by=excluded.updated_by, updated_at=now()
    returning * into v_result;
  end if;
  return v_result;
end;
$function$


grant execute on function public.update_attendance_award_settings(smallint,integer) to authenticated;
grant execute on function public.create_attendance_award_period(date,text) to authenticated;
grant execute on function public.calculate_shift_attendance_awards(uuid) to authenticated;
grant execute on function public.review_shift_attendance_award(uuid,text,text) to authenticated;
grant execute on function public.issue_shift_attendance_award_certificate(uuid,text,text) to authenticated;
grant execute on function public.list_shift_attendance_award_results(uuid) to authenticated;
