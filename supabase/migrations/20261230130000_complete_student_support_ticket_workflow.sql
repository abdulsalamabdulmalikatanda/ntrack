-- Complete the student support conversation workflow.
-- Ticket creation and the opening message are committed atomically under the existing RLS policies.
create or replace function public.create_student_support_ticket(
  p_category text,
  p_subject text,
  p_message text
)
returns setof public.support_tickets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_org_id uuid;
  v_ticket public.support_tickets%rowtype;
begin
  if v_user_id is null then
    raise exception 'Sign in is required to submit a support request.' using errcode = '28000';
  end if;
  if p_category not in ('Attendance','Account','Registered Device','Training Shift','Notifications','Other') then
    raise exception 'Choose a valid support category.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_subject,''))) < 4 or char_length(btrim(p_subject)) > 160 then
    raise exception 'The subject must be between 4 and 160 characters.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_message,''))) < 1 or char_length(p_message) > 10000 then
    raise exception 'The message must be between 1 and 10000 characters.' using errcode = '22023';
  end if;

  select p.organisation_id into v_org_id
  from public.profiles p
  where p.id = v_user_id
    and p.role = 'student'
    and p.is_active = true
    and p.approval_status = 'approved';

  if v_org_id is null then
    raise exception 'An active, approved student account linked to an institution is required.' using errcode = '42501';
  end if;

  insert into public.support_tickets
    (organisation_id, student_profile_id, category, subject)
  values
    (v_org_id, v_user_id, p_category, btrim(p_subject))
  returning * into v_ticket;

  insert into public.support_ticket_messages
    (ticket_id, sender_profile_id, message)
  values
    (v_ticket.id, v_user_id, btrim(p_message));

  return next v_ticket;
end;
$$;

revoke all on function public.create_student_support_ticket(text,text,text) from public, anon;
grant execute on function public.create_student_support_ticket(text,text,text) to authenticated;

-- Notify institution staff when a student adds a follow-up message.
-- The first message is excluded because the ticket-created event already notifies staff.
create or replace function private.notify_support_ticket_student_reply()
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
    and t.student_profile_id = new.sender_profile_id
    and p.organisation_id = t.organisation_id
    and p.role = 'student'
    and p.is_active = true
    and p.approval_status = 'approved';

  if v_org is null then
    return new;
  end if;

  if not exists (
    select 1 from public.support_ticket_messages prior
    where prior.ticket_id = new.ticket_id
      and prior.id <> new.id
  ) then
    return new;
  end if;

  insert into public.audit_logs
    (organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id, outcome, metadata)
  values
    (v_org, new.sender_profile_id, v_actor_role, 'support.ticket_student_replied',
     'support_ticket', new.ticket_id, 'success',
     jsonb_build_object('ticket_number', v_ticket_number))
  returning id into v_audit_id;

  if coalesce((
    select pref.enabled
    from public.organisation_notification_preferences pref
    where pref.organisation_id = v_org
      and pref.event_type = 'support_ticket_reply'
  ), true) then
    insert into public.institution_notifications
      (organisation_id, recipient_profile_id, source_audit_log_id, title, message, category, priority)
    select v_org, p.id, v_audit_id, 'Student replied to a support request',
      format('A student added a reply to support request %s.', v_ticket_number),
      'Support', 'info'
    from public.profiles p
    where p.organisation_id = v_org
      and p.role in ('admin','super_admin')
      and p.is_active = true
    on conflict (recipient_profile_id, source_audit_log_id) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function private.notify_support_ticket_student_reply() from public, anon, authenticated;

drop trigger if exists support_ticket_student_reply_notify_staff on public.support_ticket_messages;
create trigger support_ticket_student_reply_notify_staff
  after insert on public.support_ticket_messages
  for each row execute function private.notify_support_ticket_student_reply();
