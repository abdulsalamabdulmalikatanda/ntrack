drop policy if exists certificates_read_scoped on public.certificates;
create policy certificates_read_scoped on public.certificates
for select to authenticated
using (
  student_profile_id=(select auth.uid())
  or private.can_manage_batch_attendance(organisation_id,batch_id)
  or private.is_active_super_admin()
  or (
    attendance_award_period_id is not null
    and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role='admin' and p.organisation_id=certificates.organisation_id)
  )
);
