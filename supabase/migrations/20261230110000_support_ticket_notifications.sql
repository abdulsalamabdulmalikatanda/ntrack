-- Connect support-ticket lifecycle events to the existing institution notification inbox.
-- Notifications contain ticket references and event summaries only; message bodies stay private.

alter table public.institution_notifications
  drop constraint if exists institution_notifications_category_check;
alter table public.institution_notifications
  add constraint institution_notifications_category_check
  check (category = any (array[
    'Applications','Security','Academic operations','Accounts','System','Attendance','Support'
  ]::text[]));

alter table public.audit_logs
  drop constraint if exists audit_logs_entity_type_check;
alter table public.audit_logs
  add constraint audit_logs_entity_type_check
  check (entity_type = any (array[
    'account_invitation','profile','student_registration','academic_period','programme','course',
    'batch','instructor_assignment','student_enrolment','timetable','class_session','attendance',
    'certificate','device','organisation','training_shift','student_shift_assignment','support_ticket'
  ]::text[]));

create or replace function private.notify_support_ticket_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_audit_id uuid;
  v_actor_role text;
begin
  select p.role into v_actor_role
  from public.profiles p
  where p.id = new.student_profile_id;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action, entity_type,
    entity_id, outcome, metadata
  ) values (
    new.organisation_id, new.student_profile_id, coalesce(v_actor_role, 'student'),
    'support.ticket_submitted', 'support_ticket', new.id, 'success',
    jsonb_build_object('ticket_number', new.ticket_number, 'category', new.category)
  ) returning id into v_audit_id;

  insert into public.institution_notifications (
    organisation_id, recipient_profile_id, source_audit_log_id,
    title, message, category, priority
  )
  select new.organisation_id, p.id, v_audit_id,
    'New student support request',
    format('A student submitted support request %s: %s', new.ticket_number, new.subject),
    'Support', 'info'
  from public.profiles p
  where p.organisation_id = new.organisation_id
    and p.role in ('admin', 'super_admin')
    and p.is_active = true
  on conflict (recipient_profile_id, source_audit_log_id) do nothing;

  return new;
end;
$$;

create or replace function private.notify_support_ticket_staff_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_student uuid;
  v_ticket_number text;
  v_actor_role text;
  v_audit_id uuid;
begin
  select t.organisation_id, t.student_profile_id, t.ticket_number, p.role
    into v_org, v_student, v_ticket_number, v_actor_role
  from public.support_tickets t
  join public.profiles p on p.id = new.sender_profile_id
  where t.id = new.ticket_id
    and p.organisation_id = t.organisation_id
    and p.is_active = true
    and p.role in ('admin', 'super_admin');

  if v_org is null or v_student is null then
    return new;
  end if;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action, entity_type,
    entity_id, outcome, metadata
  ) values (
    v_org, new.sender_profile_id, v_actor_role,
    'support.ticket_replied', 'support_ticket', new.ticket_id, 'success',
    jsonb_build_object('ticket_number', v_ticket_number)
  ) returning id into v_audit_id;

  insert into public.institution_notifications (
    organisation_id, recipient_profile_id, source_audit_log_id,
    title, message, category, priority
  ) values (
    v_org, v_student, v_audit_id,
    'New support reply',
    format('The support team replied to your request %s.', v_ticket_number),
    'Support', 'info'
  )
  on conflict (recipient_profile_id, source_audit_log_id) do nothing;

  return new;
end;
$$;

create or replace function private.notify_support_ticket_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_audit_id uuid;
  v_status_label text;
begin
  select p.role into v_actor_role
  from public.profiles p
  where p.id = (select auth.uid())
    and p.organisation_id = new.organisation_id
    and p.is_active = true
    and p.role in ('admin', 'super_admin');

  if v_actor_role is null then
    return new;
  end if;

  v_status_label := initcap(replace(new.status, '_', ' '));

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action, entity_type,
    entity_id, outcome, metadata
  ) values (
    new.organisation_id, (select auth.uid()), v_actor_role,
    'support.ticket_status_changed', 'support_ticket', new.id, 'success',
    jsonb_build_object('ticket_number', new.ticket_number, 'old_status', old.status, 'new_status', new.status)
  ) returning id into v_audit_id;

  insert into public.institution_notifications (
    organisation_id, recipient_profile_id, source_audit_log_id,
    title, message, category, priority
  ) values (
    new.organisation_id, new.student_profile_id, v_audit_id,
    'Support request status updated',
    format('Your request %s is now %s.', new.ticket_number, v_status_label),
    'Support', 'info'
  )
  on conflict (recipient_profile_id, source_audit_log_id) do nothing;

  return new;
end;
$$;

revoke all on function private.notify_support_ticket_created() from public, anon, authenticated;
revoke all on function private.notify_support_ticket_staff_reply() from public, anon, authenticated;
revoke all on function private.notify_support_ticket_status_change() from public, anon, authenticated;

drop trigger if exists support_ticket_created_notify_staff on public.support_tickets;
create trigger support_ticket_created_notify_staff
  after insert on public.support_tickets
  for each row execute function private.notify_support_ticket_created();

drop trigger if exists support_ticket_staff_reply_notify_student on public.support_ticket_messages;
create trigger support_ticket_staff_reply_notify_student
  after insert on public.support_ticket_messages
  for each row execute function private.notify_support_ticket_staff_reply();

drop trigger if exists support_ticket_status_notify_student on public.support_tickets;
create trigger support_ticket_status_notify_student
  after update of status on public.support_tickets
  for each row when (old.status is distinct from new.status)
  execute function private.notify_support_ticket_status_change();
