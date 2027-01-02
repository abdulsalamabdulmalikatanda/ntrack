-- Fix ambiguous output-column references in the shift-award results RPC.
-- RETURNS TABLE exposes an output variable named "id"; qualify profile/run IDs
-- in the initial lookups so authenticated callers can retrieve calculated rows.

create or replace function public.list_shift_attendance_award_results(p_calculation_run_id uuid)
returns table(
  id uuid, student_profile_id uuid, student_name text, student_number text,
  shift_id uuid, shift_name text, expected_shift_count integer, present_count integer,
  late_count integer, absent_count integer, excused_count integer,
  attendance_percentage numeric, on_time_percentage numeric, consistency_percentage numeric,
  rank_position integer, is_winner boolean, review_status text, review_reason text,
  certificate_id uuid, certificate_number text, certificate_status text
)
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_run public.attendance_award_runs%rowtype;
begin
  select pr.* into v_profile
  from public.profiles pr
  where pr.id=v_actor and pr.is_active and pr.deleted_at is null;

  if v_actor is null or not found or v_profile.role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can view institution award results.' using errcode='42501';
  end if;

  select ar.* into v_run
  from public.attendance_award_runs ar
  where ar.id=p_calculation_run_id;

  if not found or (v_profile.role='admin' and v_run.organisation_id<>v_profile.organisation_id) then
    raise exception 'Award calculation not found or access denied.' using errcode='42501';
  end if;

  return query
  select r.id,r.student_profile_id,pr.full_name,sp.student_number,r.shift_id,s.name,
    r.expected_shift_count,r.present_count,r.late_count,r.absent_count,r.excused_count,
    r.attendance_percentage,r.on_time_percentage,r.consistency_percentage,
    r.rank_position,r.is_winner,r.review_status,r.review_reason,c.id,c.certificate_number,c.status
  from public.attendance_award_results r
  join public.profiles pr on pr.id=r.student_profile_id
  left join public.student_profiles sp on sp.profile_id=r.student_profile_id
  left join public.training_shifts s on s.id=r.shift_id
  left join public.certificates c on c.attendance_award_result_id=r.id
  where r.calculation_run_id=p_calculation_run_id
  order by s.sort_order,r.rank_position nulls last,pr.full_name;
end;
$function$;
