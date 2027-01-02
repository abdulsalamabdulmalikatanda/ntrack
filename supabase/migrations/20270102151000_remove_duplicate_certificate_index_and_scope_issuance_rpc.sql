-- Keep the pre-existing certificate/result uniqueness index and limit issuance
-- to authenticated callers; the function itself still enforces active Admin roles.
begin;

drop index if exists public.certificates_attendance_award_result_unique;

revoke all on function public.issue_shift_attendance_award_certificate(uuid,text,text)
  from public, anon;
grant execute on function public.issue_shift_attendance_award_certificate(uuid,text,text)
  to authenticated;

commit;
