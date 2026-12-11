grant insert,update on public.award_calculation_runs to authenticated;
grant insert on public.award_eligibility to authenticated;
grant update on public.award_eligibility to authenticated;
create policy award_runs_admin_insert on public.award_calculation_runs for insert to authenticated with check (
  calculated_by=(select auth.uid()) and exists(
    select 1 from public.award_criteria c where c.id=award_criteria_id and c.organisation_id=award_calculation_runs.organisation_id
      and private.can_manage_batch_attendance(c.organisation_id,c.batch_id)
      and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin'))
  )
);
create policy award_runs_admin_update on public.award_calculation_runs for update to authenticated using (
  exists(select 1 from public.award_criteria c where c.id=award_criteria_id and private.can_manage_batch_attendance(c.organisation_id,c.batch_id)
    and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin')))
) with check (
  exists(select 1 from public.award_criteria c where c.id=award_criteria_id and private.can_manage_batch_attendance(c.organisation_id,c.batch_id)
    and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin')))
);
create policy award_eligibility_admin_insert on public.award_eligibility for insert to authenticated with check (
  exists(select 1 from public.award_calculation_runs r join public.award_criteria c on c.id=r.award_criteria_id
    where r.id=calculation_run_id and r.organisation_id=award_eligibility.organisation_id
      and private.can_manage_batch_attendance(c.organisation_id,c.batch_id)
      and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin')))
);
create policy award_eligibility_admin_update on public.award_eligibility for update to authenticated using (
  exists(select 1 from public.award_calculation_runs r join public.award_criteria c on c.id=r.award_criteria_id
    where r.id=calculation_run_id and private.can_manage_batch_attendance(c.organisation_id,c.batch_id)
      and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin')))
) with check (
  exists(select 1 from public.award_calculation_runs r join public.award_criteria c on c.id=r.award_criteria_id
    where r.id=calculation_run_id and private.can_manage_batch_attendance(c.organisation_id,c.batch_id)
      and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin')))
);
