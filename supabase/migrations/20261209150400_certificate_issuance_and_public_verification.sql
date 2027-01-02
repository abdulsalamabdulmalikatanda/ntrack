alter table public.certificates
  add column award_eligibility_id uuid,
  add column award_criteria_id uuid references public.award_criteria(id) on delete restrict,
  add column calculation_run_id uuid references public.award_calculation_runs(id) on delete restrict,
  add column academic_period_id uuid references public.academic_periods(id) on delete restrict,
  add column certificate_title text,
  add column signatory_name text,
  add column signatory_designation text,
  add column template_key text not null default 'ontells-classic';
update public.certificates set certificate_title=coalesce(nullif(criteria_snapshot->>'award_name',''),'Certificate of Achievement') where certificate_title is null;
alter table public.certificates alter column certificate_title set not null;
alter table public.certificates add constraint certificates_award_eligibility_fk foreign key (award_eligibility_id) references public.award_eligibility(id) on delete restrict;
create unique index certificates_award_eligibility_unique on public.certificates(award_eligibility_id) where award_eligibility_id is not null;
create policy certificates_admin_issue on public.certificates for insert to authenticated with check (
  status='issued' and issued_by=(select auth.uid()) and revoked_at is null and revoked_by is null and revocation_reason is null
  and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin'))
  and private.can_manage_batch_attendance(organisation_id,batch_id)
  and exists(select 1 from public.award_eligibility ae where ae.id=award_eligibility_id and ae.organisation_id=certificates.organisation_id
    and ae.student_profile_id=certificates.student_profile_id and ae.review_status='approved' and ae.is_eligible)
);
grant insert on public.certificates to authenticated;
create or replace function public.issue_award_certificate(p_eligibility_id uuid,p_signatory_name text,p_signatory_designation text)
returns table(certificate_id uuid,certificate_number text,certificate_title text,issued_at timestamptz,attendance_percentage numeric)
language plpgsql security invoker set search_path=''
as $function$
declare
  v_actor uuid := (select auth.uid()); v_role text; v_eligibility public.award_eligibility%rowtype;
  v_run public.award_calculation_runs%rowtype; v_criteria public.award_criteria%rowtype;
  v_student_name text; v_student_number text; v_course_code text; v_course_title text; v_section_name text; v_period_name text; v_org_name text;
  v_certificate_id uuid; v_number text; v_title text; v_snapshot jsonb; v_issued_at timestamptz := now();
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('admin','super_admin') then raise exception 'Only active Admins and Super Admins can issue certificates.' using errcode='42501'; end if;
  if nullif(btrim(p_signatory_name),'') is null or nullif(btrim(p_signatory_designation),'') is null then raise exception 'Enter the authorised signatory name and designation.' using errcode='22023'; end if;
  select * into v_eligibility from public.award_eligibility ae where ae.id=p_eligibility_id;
  if not found or v_eligibility.review_status<>'approved' or not v_eligibility.is_eligible then raise exception 'Only approved eligible students can receive certificates.' using errcode='42501'; end if;
  select * into v_run from public.award_calculation_runs r where r.id=v_eligibility.calculation_run_id;
  select * into v_criteria from public.award_criteria c where c.id=v_run.award_criteria_id;
  if not private.can_manage_batch_attendance(v_criteria.organisation_id,v_criteria.batch_id) then raise exception 'You are not authorised to issue a certificate for this Section.' using errcode='42501'; end if;
  if exists(select 1 from public.certificates c where c.award_eligibility_id=v_eligibility.id) then raise exception 'A certificate has already been issued for this eligibility result.' using errcode='23505'; end if;
  select p.full_name,sp.student_number into v_student_name,v_student_number from public.profiles p join public.student_profiles sp on sp.profile_id=p.id where p.id=v_eligibility.student_profile_id;
  select c.code,c.title,tb.display_name,o.name into v_course_code,v_course_title,v_section_name,v_org_name
    from public.courses c join public.training_batches tb on tb.course_id=c.id join public.organisations o on o.id=c.organisation_id
    where c.id=v_criteria.course_id and tb.id=v_criteria.batch_id;
  if v_criteria.academic_period_id is not null then select ap.name into v_period_name from public.academic_periods ap where ap.id=v_criteria.academic_period_id; end if;
  v_title:=v_criteria.award_name;
  v_number:='NTL-CERT-'||to_char(v_issued_at,'YYYY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  v_snapshot:=jsonb_build_object('award_name',v_title,'description',v_criteria.description,'student_name',v_student_name,'student_number',v_student_number,
    'course_code',v_course_code,'course_title',v_course_title,'section_name',v_section_name,'institution_name',v_org_name,'issuer_name','N-Tels',
    'academic_period_name',v_period_name,'from_date',v_run.from_date,'through_date',v_run.through_date,'attendance_percentage',v_eligibility.attendance_percentage,
    'attendance_total',v_eligibility.attendance_total,'present_count',v_eligibility.present_count,'late_count',v_eligibility.late_count,
    'absent_count',v_eligibility.absent_count,'excused_count',v_eligibility.excused_count,'signatory_name',btrim(p_signatory_name),
    'signatory_designation',btrim(p_signatory_designation),'template_key','ontells-classic','criteria_snapshot',v_run.criteria_snapshot);
  insert into public.certificates(organisation_id,student_profile_id,course_id,batch_id,certificate_number,status,issued_at,issued_by,attendance_percentage,
    criteria_snapshot,award_eligibility_id,award_criteria_id,calculation_run_id,academic_period_id,certificate_title,signatory_name,signatory_designation,template_key)
  values(v_criteria.organisation_id,v_eligibility.student_profile_id,v_criteria.course_id,v_criteria.batch_id,v_number,'issued',v_issued_at,v_actor,
    v_eligibility.attendance_percentage,v_snapshot,v_eligibility.id,v_criteria.id,v_run.id,v_criteria.academic_period_id,v_title,btrim(p_signatory_name),btrim(p_signatory_designation),'ontells-classic')
  returning id into v_certificate_id;
  return query select v_certificate_id,v_number,v_title,v_issued_at,v_eligibility.attendance_percentage;
end;
$function$;
revoke all on function public.issue_award_certificate(uuid,text,text) from public,anon;
grant execute on function public.issue_award_certificate(uuid,text,text) to authenticated;
drop function public.list_award_eligibility(uuid);
create function public.list_award_eligibility(p_calculation_run_id uuid)
returns table(eligibility_id uuid,student_profile_id uuid,student_number text,student_name text,attendance_total integer,present_count integer,late_count integer,absent_count integer,excused_count integer,attendance_percentage numeric,is_eligible boolean,review_status text,review_reason text,certificate_number text,certificate_status text)
language plpgsql security invoker set search_path=''
as $function$
declare v_role text; v_org uuid; v_batch uuid;
begin
  select p.role into v_role from public.profiles p where p.id=(select auth.uid()) and p.is_active;
  select c.organisation_id,c.batch_id into v_org,v_batch from public.award_calculation_runs r join public.award_criteria c on c.id=r.award_criteria_id where r.id=p_calculation_run_id;
  if v_org is null or v_role not in ('admin','super_admin','instructor') or not private.can_manage_batch_attendance(v_org,v_batch) then raise exception 'Award calculation not found or access denied.' using errcode='42501'; end if;
  return query select ae.id,ae.student_profile_id,sp.student_number,p.full_name,ae.attendance_total,ae.present_count,ae.late_count,ae.absent_count,ae.excused_count,
    ae.attendance_percentage,ae.is_eligible,ae.review_status,ae.review_reason,c.certificate_number,c.status
    from public.award_eligibility ae join public.student_profiles sp on sp.profile_id=ae.student_profile_id
    join public.profiles p on p.id=sp.profile_id left join public.certificates c on c.award_eligibility_id=ae.id
    where ae.calculation_run_id=p_calculation_run_id order by ae.is_eligible desc,p.full_name;
end;
$function$;
revoke all on function public.list_award_eligibility(uuid) from public,anon;
grant execute on function public.list_award_eligibility(uuid) to authenticated;
create or replace function public.verify_certificate(p_certificate_number text)
returns table(is_valid boolean,status text,certificate_number text,certificate_title text,institution_name text,student_name text,issued_at timestamptz)
language sql stable security definer set search_path=''
as $function$
  select c.status='issued',c.status,c.certificate_number,c.certificate_title,o.name,p.full_name,c.issued_at
  from public.certificates c join public.organisations o on o.id=c.organisation_id join public.profiles p on p.id=c.student_profile_id
  where upper(c.certificate_number)=upper(btrim(p_certificate_number))
  union all
  select false,'not_found',null::text,null::text,null::text,null::text,null::timestamptz
  where not exists(select 1 from public.certificates c where upper(c.certificate_number)=upper(btrim(p_certificate_number)));
$function$;
revoke all on function public.verify_certificate(text) from public;
grant execute on function public.verify_certificate(text) to anon,authenticated;