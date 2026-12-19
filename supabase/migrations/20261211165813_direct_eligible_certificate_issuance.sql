-- Eligibility is calculated by the system. Admins issue certificates directly to eligible students;
-- an explicit exclusion from an older review remains respected.
drop policy if exists certificates_admin_issue on public.certificates;
create policy certificates_admin_issue on public.certificates
for insert to authenticated
with check (
  status='issued'
  and issued_by=(select auth.uid())
  and revoked_at is null
  and revoked_by is null
  and revocation_reason is null
  and exists (
    select 1 from public.profiles p
    where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin')
  )
  and private.can_manage_batch_attendance(organisation_id,batch_id)
  and exists (
    select 1 from public.award_eligibility ae
    where ae.id=award_eligibility_id
      and ae.organisation_id=certificates.organisation_id
      and ae.student_profile_id=certificates.student_profile_id
      and ae.is_eligible
      and ae.review_status <> 'excluded'
  )
);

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
  if not found or v_eligibility.review_status='excluded' or not v_eligibility.is_eligible then raise exception 'Only eligible students who have not been excluded can receive certificates.' using errcode='42501'; end if;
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
