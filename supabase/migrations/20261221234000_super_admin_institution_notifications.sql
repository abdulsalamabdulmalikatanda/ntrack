create table if not exists public.institution_notifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  recipient_profile_id uuid not null references public.profiles(id) on delete cascade,
  source_audit_log_id uuid not null references public.audit_logs(id) on delete cascade,
  title text not null,
  message text not null,
  category text not null check (category in ('Applications','Security','Academic operations','Accounts','System')),
  priority text not null check (priority in ('info','warning','critical')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  popup_dismissed_at timestamptz,
  constraint institution_notifications_recipient_source_unique unique (recipient_profile_id, source_audit_log_id)
);
create index if not exists institution_notifications_recipient_created_idx on public.institution_notifications (recipient_profile_id, created_at desc);
create index if not exists institution_notifications_unread_idx on public.institution_notifications (recipient_profile_id, created_at desc) where read_at is null;
alter table public.institution_notifications enable row level security;
revoke all on public.institution_notifications from anon, authenticated;
grant select on public.institution_notifications to authenticated;
grant update (read_at, popup_dismissed_at) on public.institution_notifications to authenticated;
drop policy if exists "Users read own institution notifications" on public.institution_notifications;
create policy "Users read own institution notifications" on public.institution_notifications for select to authenticated using (recipient_profile_id = (select auth.uid()));
drop policy if exists "Users update own institution notification state" on public.institution_notifications;
create policy "Users update own institution notification state" on public.institution_notifications for update to authenticated using (recipient_profile_id = (select auth.uid())) with check (recipient_profile_id = (select auth.uid()));
create or replace function public.create_super_admin_institution_notification()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_title text; v_message text; v_category text; v_priority text;
begin
  if new.organisation_id is null then return new; end if;
  if new.outcome <> 'success' then
    v_title := 'An institutional action needs attention';
    v_message := coalesce(nullif(new.reason, ''), 'A recorded institutional action did not complete successfully.');
    v_category := 'System'; v_priority := 'critical';
  else
    case new.action
      when 'student.registration_submitted' then v_title := 'New student application'; v_message := 'A student registration has been submitted and is waiting for review.'; v_category := 'Applications'; v_priority := 'warning';
      when 'device.reactivation_requested' then v_title := 'Device reactivation requested'; v_message := 'A student has requested access to a previously revoked device. Review the request.'; v_category := 'Security'; v_priority := 'warning';
      when 'device.revoke' then v_title := 'A device was revoked'; v_message := 'A registered device was revoked by an administrator.'; v_category := 'Security'; v_priority := 'warning';
      when 'class_session.cancelled' then v_title := 'Class session cancelled'; v_message := 'A scheduled class session was cancelled.'; v_category := 'Academic operations'; v_priority := 'warning';
      when 'student_account.suspended' then v_title := 'Student account suspended'; v_message := 'A student account was suspended. Review the account record if needed.'; v_category := 'Accounts'; v_priority := 'warning';
      when 'instructor_account.suspended' then v_title := 'Instructor account suspended'; v_message := 'An instructor account was suspended. Review the account record if needed.'; v_category := 'Accounts'; v_priority := 'warning';
      when 'admin_account.suspended' then v_title := 'Administrator account suspended'; v_message := 'An administrator account was suspended. Review the account record if needed.'; v_category := 'Accounts'; v_priority := 'critical';
      else return new;
    end case;
  end if;
  insert into public.institution_notifications (organisation_id, recipient_profile_id, source_audit_log_id, title, message, category, priority)
  select new.organisation_id, p.id, new.id, v_title, v_message, v_category, v_priority
  from public.profiles p
  where p.organisation_id = new.organisation_id and p.role = 'super_admin' and p.is_active = true
  on conflict (recipient_profile_id, source_audit_log_id) do nothing;
  return new;
end;
$$;
revoke all on function public.create_super_admin_institution_notification() from public, anon, authenticated;
drop trigger if exists audit_logs_create_super_admin_notification on public.audit_logs;
create trigger audit_logs_create_super_admin_notification after insert on public.audit_logs for each row execute function public.create_super_admin_institution_notification();