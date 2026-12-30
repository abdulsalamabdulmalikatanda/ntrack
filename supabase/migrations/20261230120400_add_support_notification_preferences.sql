-- Add institution controls for the three in-app support notification events.
alter table public.organisation_notification_preferences
  drop constraint if exists organisation_notification_preferences_event_type_check;
alter table public.organisation_notification_preferences
  add constraint organisation_notification_preferences_event_type_check
  check (event_type = any (array[
    'student_approved','student_rejected','student_absence',
    'support_ticket_created','support_ticket_reply','support_ticket_status_changed'
  ]));

create or replace function private.get_organisation_notification_preferences()
returns table(event_type text, enabled boolean)
language plpgsql stable security definer set search_path to ''
as $function$
declare v_org uuid;
begin
  select p.organisation_id into v_org from public.profiles p
  where p.id=(select auth.uid()) and p.role='super_admin'
    and p.is_active=true and p.approval_status='approved';
  if v_org is null then
    raise exception 'Only an active, approved Super Admin can view notification preferences.' using errcode='42501';
  end if;
  return query
  select events.event_type, coalesce(pref.enabled,true)
  from (values
    ('student_approved'::text),('student_rejected'::text),('student_absence'::text),
    ('support_ticket_created'::text),('support_ticket_reply'::text),('support_ticket_status_changed'::text)
  ) events(event_type)
  left join public.organisation_notification_preferences pref
    on pref.organisation_id=v_org and pref.event_type=events.event_type
  order by events.event_type;
end;
$function$;

create or replace function private.update_organisation_notification_preferences(p_preferences jsonb)
returns table(event_type text, enabled boolean, updated_at timestamptz)
language plpgsql security definer set search_path to ''
as $function$
declare v_org uuid; v_actor uuid;
begin
  v_actor := (select auth.uid());
  select p.organisation_id into v_org from public.profiles p
  where p.id=v_actor and p.role='super_admin' and p.is_active=true and p.approval_status='approved';
  if v_org is null then
    raise exception 'Only an active, approved Super Admin can update notification preferences.' using errcode='42501';
  end if;
  if p_preferences is null or jsonb_typeof(p_preferences)<>'object'
    or exists(select 1 from jsonb_each(p_preferences) e where
      e.key not in ('student_approved','student_rejected','student_absence',
        'support_ticket_created','support_ticket_reply','support_ticket_status_changed')
      or jsonb_typeof(e.value)<>'boolean')
    or not (p_preferences ? 'student_approved')
    or not (p_preferences ? 'student_rejected')
    or not (p_preferences ? 'student_absence')
    or not (p_preferences ? 'support_ticket_created')
    or not (p_preferences ? 'support_ticket_reply')
    or not (p_preferences ? 'support_ticket_status_changed') then
    raise exception 'Provide boolean values for all supported notification events.' using errcode='22023';
  end if;
  insert into public.organisation_notification_preferences
    (organisation_id,event_type,enabled,updated_by,updated_at)
  select v_org,e.key,(e.value #>> '{}')::boolean,v_actor,pg_catalog.now()
  from jsonb_each(p_preferences) e
  on conflict on constraint organisation_notification_preferences_org_event_key
  do update set enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
  insert into public.audit_logs
    (organisation_id,actor_profile_id,actor_role,action,entity_type,outcome,metadata)
  values (v_org,v_actor,'super_admin','organisation.notification_preferences_updated',
    'organisation','success',jsonb_build_object('preferences',p_preferences));
  return query select pref.event_type,pref.enabled,pref.updated_at
    from public.organisation_notification_preferences pref
    where pref.organisation_id=v_org order by pref.event_type;
end;
$function$;

create or replace function private.notify_support_ticket_created()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_audit_id uuid; v_actor_role text;
begin
  select p.role into v_actor_role from public.profiles p where p.id=new.student_profile_id;
  insert into public.audit_logs
    (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,outcome,metadata)
  values (new.organisation_id,new.student_profile_id,coalesce(v_actor_role,'student'),
    'support.ticket_submitted','support_ticket',new.id,'success',
    jsonb_build_object('ticket_number',new.ticket_number,'category',new.category))
  returning id into v_audit_id;
  insert into public.institution_notifications
    (organisation_id,recipient_profile_id,source_audit_log_id,title,message,category,priority)
  select new.organisation_id,p.id,v_audit_id,'New student support request',
    format('A student submitted support request %s: %s',new.ticket_number,new.subject),'Support','info'
  from public.profiles p
  where p.organisation_id=new.organisation_id and p.role in ('admin','super_admin')
    and p.is_active=true
    and coalesce((select pref.enabled from public.organisation_notification_preferences pref
      where pref.organisation_id=new.organisation_id and pref.event_type='support_ticket_created'),true)
  on conflict (recipient_profile_id,source_audit_log_id) do nothing;
  return new;
end;
$function$;

create or replace function private.notify_support_ticket_staff_reply()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_org uuid; v_student uuid; v_ticket_number text; v_actor_role text; v_audit_id uuid;
begin
  select t.organisation_id,t.student_profile_id,t.ticket_number,p.role
    into v_org,v_student,v_ticket_number,v_actor_role
  from public.support_tickets t join public.profiles p on p.id=new.sender_profile_id
  where t.id=new.ticket_id and p.organisation_id=t.organisation_id
    and p.is_active=true and p.role in ('admin','super_admin');
  if v_org is null or v_student is null then return new; end if;
  insert into public.audit_logs
    (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,outcome,metadata)
  values (v_org,new.sender_profile_id,v_actor_role,'support.ticket_replied','support_ticket',
    new.ticket_id,'success',jsonb_build_object('ticket_number',v_ticket_number))
  returning id into v_audit_id;
  if coalesce((select pref.enabled from public.organisation_notification_preferences pref
      where pref.organisation_id=v_org and pref.event_type='support_ticket_reply'),true) then
    insert into public.institution_notifications
      (organisation_id,recipient_profile_id,source_audit_log_id,title,message,category,priority)
    values (v_org,v_student,v_audit_id,'New support reply',
      format('The support team replied to your request %s.',v_ticket_number),'Support','info')
    on conflict (recipient_profile_id,source_audit_log_id) do nothing;
  end if;
  return new;
end;
$function$;

create or replace function private.notify_support_ticket_status_change()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_actor_role text; v_audit_id uuid; v_status_label text;
begin
  select p.role into v_actor_role from public.profiles p
  where p.id=(select auth.uid()) and p.organisation_id=new.organisation_id
    and p.is_active=true and p.role in ('admin','super_admin');
  if v_actor_role is null then return new; end if;
  v_status_label:=initcap(replace(new.status,'_',' '));
  insert into public.audit_logs
    (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,outcome,metadata)
  values (new.organisation_id,(select auth.uid()),v_actor_role,'support.ticket_status_changed',
    'support_ticket',new.id,'success',
    jsonb_build_object('ticket_number',new.ticket_number,'old_status',old.status,'new_status',new.status))
  returning id into v_audit_id;
  if coalesce((select pref.enabled from public.organisation_notification_preferences pref
      where pref.organisation_id=new.organisation_id and pref.event_type='support_ticket_status_changed'),true) then
    insert into public.institution_notifications
      (organisation_id,recipient_profile_id,source_audit_log_id,title,message,category,priority)
    values (new.organisation_id,new.student_profile_id,v_audit_id,'Support request status updated',
      format('Your request %s is now %s.',new.ticket_number,v_status_label),'Support','info')
    on conflict (recipient_profile_id,source_audit_log_id) do nothing;
  end if;
  return new;
end;
$function$;
