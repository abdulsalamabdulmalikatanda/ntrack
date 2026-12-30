CREATE OR REPLACE FUNCTION public.issue_shift_attendance_award_certificate(p_result_id uuid, p_signatory_name text, p_signatory_designation text)
 RETURNS TABLE(certificate_id uuid, certificate_number text, certificate_title text, issued_at timestamp with time zone, attendance_percentage numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_actor uuid:=(select auth.uid()); v_profile public.profiles%rowtype; v_result public.attendance_award_results%rowtype;
 v_run public.attendance_award_runs%rowtype; v_period public.attendance_award_periods%rowtype;
 v_org public.organisations%rowtype; v_student public.profiles%rowtype; v_student_number text; v_shift_name text;
 v_title text; v_number text; v_issued timestamptz:=now(); v_certificate uuid; v_snapshot jsonb;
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
 select name into v_shift_name from public.training_shifts where id=v_result.shift_id;
 v_title:=case v_result.rank_position when 1 then 'Outstanding Attendance Award' when 2 then 'Excellent Attendance Award' else 'Consistent Attendance Award' end;
 v_number:='NTL-CERT-'||to_char(v_issued,'YYYY')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
 v_snapshot:=jsonb_build_object('award_name',v_title,'description','Awarded for verified attendance, punctuality and consistency during the stated award period.',
 'student_name',v_student.full_name,'student_number',v_student_number,'institution_name',v_org.name,'period_name',v_period.name,
 'from_date',v_period.starts_on,'through_date',v_period.ends_on,'shift_name',v_shift_name,'attendance_percentage',v_result.attendance_percentage,
 'on_time_percentage',v_result.on_time_percentage,'consistency_percentage',v_result.consistency_percentage,'expected_shift_count',v_result.expected_shift_count,
 'present_count',v_result.present_count,'late_count',v_result.late_count,'absent_count',v_result.absent_count,'excused_count',v_result.excused_count,
 'rank_position',v_result.rank_position,'signatory_name',btrim(p_signatory_name),'signatory_designation',btrim(p_signatory_designation),'award_mode','shift_attendance_period');
 insert into public.certificates(organisation_id,student_profile_id,course_id,batch_id,certificate_number,status,issued_at,issued_by,
 attendance_percentage,criteria_snapshot,attendance_award_period_id,attendance_award_result_id,certificate_title,signatory_name,signatory_designation,template_key)
 values(v_result.organisation_id,v_result.student_profile_id,null,null,v_number,'issued',v_issued,v_actor,v_result.attendance_percentage,
 v_snapshot,v_period.id,v_result.id,v_title,btrim(p_signatory_name),btrim(p_signatory_designation),'ontells-classic') returning id into v_certificate;
 return query select v_certificate,v_number,v_title,v_issued,v_result.attendance_percentage;
end;
$function$

grant execute on function public.issue_shift_attendance_award_certificate(uuid,text,text) to authenticated;
