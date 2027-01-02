-- Restrict award result and certificate writes to the guarded database workflows.
-- The client can read scoped award records, but cannot insert or rewrite calculated results.

alter function public.calculate_award_eligibility(uuid) security definer;
revoke all on function public.calculate_award_eligibility(uuid) from public, anon;
grant execute on function public.calculate_award_eligibility(uuid) to authenticated;

drop policy if exists award_runs_admin_insert on public.award_calculation_runs;
drop policy if exists award_runs_admin_update on public.award_calculation_runs;
revoke insert, update on public.award_calculation_runs from authenticated;

drop policy if exists award_eligibility_admin_insert on public.award_eligibility;
drop policy if exists award_eligibility_admin_update on public.award_eligibility;
revoke insert, update on public.award_eligibility from authenticated;

drop policy if exists certificates_admin_issue on public.certificates;
revoke insert on public.certificates from authenticated;

-- Certificate issuance remains available only through issue_award_certificate(),
-- which verifies the active Admin role, Section scope, approval state and top-three rank.
-- Certificate revocation remains available through the guarded revoke RPC and UPDATE policy.
