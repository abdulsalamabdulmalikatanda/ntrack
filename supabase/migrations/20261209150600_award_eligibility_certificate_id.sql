drop function public.list_award_eligibility(uuid);
create function public.list_award_eligibility(p_calculation_run_id uuid)
returns table(eligibility_id uuid,student_profile_id uuid,student_number text,student_name text,attendance_total integer,present_count integer,late_count integer,absent_count integer,excused_count integer,attendance_percentage numeric,is_eligible boolean,review_status text,review_reason text,certificate_id uuid,certificate_number text,certificate_status text)
language plpgsql security invoker set search_path=''
as $function$
declare v_role text; v_org uuid; v_batch uuid;
begin
  select p.role into v_role from public.profiles p where p.id=(select auth.uid()) and p.is_active;
  select c.organisation_id,c.batch_id into v_org,v_batch from public.award_calculation_runs r join public.award_criteria c on c.id=r.award_criteria_id where r.id=p_calculation_run_id;
  if v_org is null or v_role not in ('admin','super_admin','instructor') or not private.can_manage_batch_attendance(v_org,v_batch) then raise exception 'Award calculation not found or access denied.' using errcode='42501'; end if;
  return query select ae.id,ae.student_profile_id,sp.student_number,p.full_name,ae.attendance_total,ae.present_count,ae.late_count,ae.absent_count,ae.excused_count,
    ae.attendance_percentage,ae.is_eligible,ae.review_status,ae.review_reason,c.id,c.certificate_number,c.status
    from public.award_eligibility ae join public.student_profiles sp on sp.profile_id=ae.student_profile_id join public.profiles p on p.id=sp.profile_id
    left join public.certificates c on c.award_eligibility_id=ae.id where ae.calculation_run_id=p_calculation_run_id order by ae.is_eligible desc,p.full_name;
end;
$function$;
revoke all on function public.list_award_eligibility(uuid) from public,anon;
grant execute on function public.list_award_eligibility(uuid) to authenticated;