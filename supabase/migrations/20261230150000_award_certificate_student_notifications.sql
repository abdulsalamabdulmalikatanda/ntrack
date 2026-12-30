-- Notify students when an attendance award certificate is officially issued.
alter table public.institution_notifications
  drop constraint if exists institution_notifications_category_check;

alter table public.institution_notifications
  add constraint institution_notifications_category_check
  check (category = any (array[
    'Applications','Security','Academic operations','Accounts','System',
    'Attendance','Support','Awards'
  ]::text[]));

create or replace function private.notify_student_certificate_issued()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_role text;
  v_audit_id uuid;
  v_notifications_enabled boolean;
begin
  if new.status <> 'issued' then
    return new;
  end if;

  select p.role into v_actor_role
  from public.profiles p
  where p.id = new.issued_by;

  if v_actor_role not in ('super_admin','admin','instructor','student') then
    v_actor_role := 'system';
  end if;

  insert into public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, metadata
  )
  values (
    new.organisation_id, new.issued_by, coalesce(v_actor_role, 'system'),
    'certificate.issued', 'certificate', new.id, 'success',
    jsonb_build_object(
      'certificate_number', new.certificate_number,
      'certificate_title', new.certificate_title,
      'award_eligibility_id', new.award_eligibility_id
    )
  )
  returning id into v_audit_id;

  select coalesce((
    select pref.enabled
    from public.organisation_notification_preferences pref
    where pref.organisation_id = new.organisation_id
      and pref.event_type = 'certificate_issued'
  ), true)
  into v_notifications_enabled;

  if v_notifications_enabled then
    insert into public.institution_notifications (
      organisation_id, recipient_profile_id, source_audit_log_id,
      title, message, category, priority
    )
    values (
      new.organisation_id, new.student_profile_id, v_audit_id,
      'Your attendance certificate is ready',
      new.certificate_title || ' (' || new.certificate_number ||
        ') has been issued. Open Awards & Certificates to view and print it.',
      'Awards', 'info'
    );
  end if;

  return new;
end;
$function$;

revoke all on function private.notify_student_certificate_issued() from public, anon, authenticated;

drop trigger if exists certificates_notify_student_on_issue on public.certificates;
create trigger certificates_notify_student_on_issue
after insert on public.certificates
for each row
when (new.status = 'issued')
execute function private.notify_student_certificate_issued();
