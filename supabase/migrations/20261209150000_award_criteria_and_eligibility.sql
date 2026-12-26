create table public.award_criteria (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  course_id uuid not null,
  batch_id uuid not null,
  academic_period_id uuid,
  award_name text not null check (length(btrim(award_name)) between 2 and 120),
  description text,
  calculation_mode text not null check (calculation_mode in ('academic_period','custom_range')),
  custom_from_date date,
  custom_through_date date,
  minimum_attendance_percentage numeric(5,2) check (minimum_attendance_percentage between 0 and 100),
  maximum_late_count integer check (maximum_late_count is null or maximum_late_count >= 0),
  maximum_absence_count integer check (maximum_absence_count is null or maximum_absence_count >= 0),
  excused_counts_as_present boolean not null default false,
  is_active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint award_criteria_batch_course_fk foreign key (organisation_id,batch_id,course_id) references public.training_batches(organisation_id,id,course_id) on delete restrict,
  constraint award_criteria_period_fk foreign key (organisation_id,academic_period_id) references public.academic_periods(organisation_id,id) on delete restrict,
  constraint award_criteria_period_range_check check (
    (calculation_mode='academic_period' and academic_period_id is not null and custom_from_date is null and custom_through_date is null)
    or (calculation_mode='custom_range' and academic_period_id is null and custom_from_date is not null and custom_through_date is not null and custom_from_date <= custom_through_date)
  )
);
create table public.award_calculation_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  award_criteria_id uuid not null references public.award_criteria(id) on delete restrict,
  criteria_snapshot jsonb not null check (jsonb_typeof(criteria_snapshot)='object'),
  from_date date not null,
  through_date date not null check (through_date >= from_date),
  calculated_by uuid not null references public.profiles(id) on delete restrict,
  calculated_at timestamptz not null default now(),
  result_count integer not null default 0 check (result_count >= 0)
);
create table public.award_eligibility (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  calculation_run_id uuid not null references public.award_calculation_runs(id) on delete restrict,
  student_profile_id uuid not null,
  attendance_total integer not null default 0 check (attendance_total >= 0),
  present_count integer not null default 0 check (present_count >= 0),
  late_count integer not null default 0 check (late_count >= 0),
  absent_count integer not null default 0 check (absent_count >= 0),
  excused_count integer not null default 0 check (excused_count >= 0),
  attendance_percentage numeric(5,2) not null default 0 check (attendance_percentage between 0 and 100),
  is_eligible boolean not null,
  review_status text not null default 'pending' check (review_status in ('pending','approved','excluded')),
  review_reason text,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint award_eligibility_student_fk foreign key (organisation_id,student_profile_id) references public.student_profiles(organisation_id,profile_id) on delete restrict,
  constraint award_eligibility_run_student_unique unique (calculation_run_id,student_profile_id),
  constraint award_eligibility_review_check check (
    (review_status='pending' and reviewed_by is null and reviewed_at is null)
    or (review_status in ('approved','excluded') and reviewed_by is not null and reviewed_at is not null)
  )
);
create index award_criteria_org_batch_idx on public.award_criteria(organisation_id,batch_id,is_active);
create index award_runs_criteria_date_idx on public.award_calculation_runs(award_criteria_id,calculated_at desc);
create index award_eligibility_run_status_idx on public.award_eligibility(calculation_run_id,review_status,is_eligible);
alter table public.award_criteria enable row level security;
alter table public.award_calculation_runs enable row level security;
alter table public.award_eligibility enable row level security;
create policy award_criteria_read_scoped on public.award_criteria for select to authenticated using (private.can_manage_batch_attendance(organisation_id,batch_id));
create policy award_criteria_admin_insert on public.award_criteria for insert to authenticated with check (
  exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin'))
  and private.can_manage_batch_attendance(organisation_id,batch_id) and created_by=(select auth.uid())
);
create policy award_criteria_admin_update on public.award_criteria for update to authenticated using (
  exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin'))
  and private.can_manage_batch_attendance(organisation_id,batch_id)
) with check (
  exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin'))
  and private.can_manage_batch_attendance(organisation_id,batch_id)
);
create policy award_runs_read_scoped on public.award_calculation_runs for select to authenticated using (
  exists(select 1 from public.award_criteria c where c.id=award_criteria_id and private.can_manage_batch_attendance(c.organisation_id,c.batch_id))
);
create policy award_eligibility_read_scoped on public.award_eligibility for select to authenticated using (
  exists(select 1 from public.award_calculation_runs r join public.award_criteria c on c.id=r.award_criteria_id where r.id=calculation_run_id and private.can_manage_batch_attendance(c.organisation_id,c.batch_id))
);
create or replace function public.calculate_award_eligibility(p_award_criteria_id uuid)
returns table(calculation_run_id uuid,result_count integer,eligible_count integer,from_date date,through_date date)
language plpgsql security invoker set search_path=''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_role text;
  v_criteria public.award_criteria%rowtype;
  v_from date;
  v_through date;
  v_run_id uuid;
  v_count integer;
  v_eligible integer;
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('admin','super_admin') then raise exception 'Only active Admins and Super Admins can calculate award eligibility.' using errcode='42501'; end if;
  select * into v_criteria from public.award_criteria c where c.id=p_award_criteria_id and c.is_active=true;
  if not found or not private.can_manage_batch_attendance(v_criteria.organisation_id,v_criteria.batch_id) then raise exception 'Award criteria not found or access denied.' using errcode='42501'; end if;
  if v_criteria.calculation_mode='academic_period' then
    select ap.starts_on,ap.ends_on into v_from,v_through from public.academic_periods ap where ap.id=v_criteria.academic_period_id and ap.organisation_id=v_criteria.organisation_id;
    if v_from is null or v_through is null then raise exception 'The selected academic period must have both a start and end date.' using errcode='22023'; end if;
  else v_from := v_criteria.custom_from_date; v_through := v_criteria.custom_through_date; end if;
  insert into public.award_calculation_runs(organisation_id,award_criteria_id,criteria_snapshot,from_date,through_date,calculated_by)
  values(v_criteria.organisation_id,v_criteria.id,jsonb_build_object(
    'award_name',v_criteria.award_name,'description',v_criteria.description,
    'minimum_attendance_percentage',v_criteria.minimum_attendance_percentage,
    'maximum_late_count',v_criteria.maximum_late_count,'maximum_absence_count',v_criteria.maximum_absence_count,
    'excused_counts_as_present',v_criteria.excused_counts_as_present,'calculation_mode',v_criteria.calculation_mode,
    'academic_period_id',v_criteria.academic_period_id
  ),v_from,v_through,v_actor) returning id into v_run_id;
  insert into public.award_eligibility(organisation_id,calculation_run_id,student_profile_id,attendance_total,present_count,late_count,absent_count,excused_count,attendance_percentage,is_eligible)
  with enrolled as (
    select distinct be.student_profile_id from public.batch_enrolments be
    where be.organisation_id=v_criteria.organisation_id and be.batch_id=v_criteria.batch_id and be.course_id=v_criteria.course_id
      and be.status='active' and be.starts_on<=v_through and (be.ends_on is null or be.ends_on>=v_from)
  ), counts as (
    select e.student_profile_id,count(ar.id)::integer total,
      count(ar.id) filter(where ar.attendance_status='present')::integer present,
      count(ar.id) filter(where ar.attendance_status='late')::integer late,
      count(ar.id) filter(where ar.attendance_status='absent')::integer absent,
      count(ar.id) filter(where ar.attendance_status='excused')::integer excused
    from enrolled e
    left join public.attendance_records ar on ar.student_profile_id=e.student_profile_id and ar.batch_id=v_criteria.batch_id
      and ar.organisation_id=v_criteria.organisation_id and ar.finalized_at is not null
    left join public.batch_sessions bs on bs.id=ar.session_id and bs.session_date between v_from and v_through
      and bs.status<>'cancelled' and bs.attendance_finalized_at is not null
    where ar.id is null or bs.id is not null group by e.student_profile_id
  )
  select v_criteria.organisation_id,v_run_id,c.student_profile_id,c.total,c.present,c.late,c.absent,c.excused,
    case when c.total=0 then 0 else round(((c.present+c.late+case when v_criteria.excused_counts_as_present then c.excused else 0 end)::numeric/c.total)*100,2) end,
    c.total>0
      and (v_criteria.minimum_attendance_percentage is null or ((c.present+c.late+case when v_criteria.excused_counts_as_present then c.excused else 0 end)::numeric/c.total*100)>=v_criteria.minimum_attendance_percentage)
      and (v_criteria.maximum_late_count is null or c.late<=v_criteria.maximum_late_count)
      and (v_criteria.maximum_absence_count is null or c.absent<=v_criteria.maximum_absence_count)
  from counts c;
  get diagnostics v_count=row_count;
  select count(*)::integer into v_eligible from public.award_eligibility ae where ae.calculation_run_id=v_run_id and ae.is_eligible;
  update public.award_calculation_runs set result_count=v_count where id=v_run_id;
  return query select v_run_id,v_count,v_eligible,v_from,v_through;
end;
$function$;
revoke all on function public.calculate_award_eligibility(uuid) from public,anon;
grant execute on function public.calculate_award_eligibility(uuid) to authenticated;