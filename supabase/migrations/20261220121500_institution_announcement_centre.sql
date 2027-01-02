-- Institution-wide announcements for Admins.
-- Admins can target active, approved students/instructors only; Admin accounts are excluded.
begin;

create table public.institution_announcements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  sender_profile_id uuid not null references public.profiles(id) on delete restrict,
  subject text not null check (char_length(btrim(subject)) between 1 and 180 and subject !~ E'[\\r\\n]'),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  audience text not null check (audience in ('all_students','all_instructors','all_learners','selected')),
  channel text not null check (channel in ('in_app','email','both')),
  created_at timestamptz not null default now()
);

create table public.institution_announcement_recipients (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.institution_announcements(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  recipient_profile_id uuid not null references public.profiles(id) on delete restrict,
  recipient_role text not null check (recipient_role in ('student','instructor')),
  recipient_email text not null check (recipient_email = lower(recipient_email)),
  in_app_enabled boolean not null default true,
  read_at timestamptz,
  email_outbox_id uuid references public.notification_outbox(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (announcement_id, recipient_profile_id)
);

create index institution_announcements_sender_idx
  on public.institution_announcements(sender_profile_id, created_at desc);
create index institution_announcement_recipients_profile_idx
  on public.institution_announcement_recipients(recipient_profile_id, created_at desc);
create index institution_announcement_recipients_message_idx
  on public.institution_announcement_recipients(announcement_id);

alter table public.institution_announcements enable row level security;
alter table public.institution_announcement_recipients enable row level security;
revoke all on public.institution_announcements from public, anon;
revoke all on public.institution_announcement_recipients from public, anon;
grant select on public.institution_announcements to authenticated;
grant select, update on public.institution_announcement_recipients to authenticated;

create or replace function private.can_view_institution_announcement(p_announcement_id uuid)
returns boolean language sql stable security definer set search_path=''
as $function$
  select exists(
    select 1 from public.institution_announcements a
    where a.id=p_announcement_id and (
      a.sender_profile_id=auth.uid()
      or exists(select 1 from public.institution_announcement_recipients r
        where r.announcement_id=a.id and r.recipient_profile_id=auth.uid() and r.in_app_enabled=true)
    )
  );
$function$;

create or replace function private.is_institution_announcement_sender(p_announcement_id uuid)
returns boolean language sql stable security definer set search_path=''
as $function$
  select exists(select 1 from public.institution_announcements a
    where a.id=p_announcement_id and a.sender_profile_id=auth.uid());
$function$;

revoke all on function private.can_view_institution_announcement(uuid) from public,anon,authenticated;
revoke all on function private.is_institution_announcement_sender(uuid) from public,anon,authenticated;

create policy institution_announcements_read_sender_or_recipient
on public.institution_announcements for select to authenticated
using (private.can_view_institution_announcement(id));

create policy institution_announcement_recipients_read_scoped
on public.institution_announcement_recipients for select to authenticated
using (
  (recipient_profile_id = (select auth.uid()) and in_app_enabled = true)
  or private.is_institution_announcement_sender(announcement_id)
);

create policy institution_announcement_recipients_mark_own_read
on public.institution_announcement_recipients for update to authenticated
using (recipient_profile_id = (select auth.uid()) and in_app_enabled = true)
with check (recipient_profile_id = (select auth.uid()) and in_app_enabled = true);

alter table public.notification_outbox drop constraint notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check
  check (event_type in ('student_approved','student_rejected','student_absence','announcement'));

create or replace function public.send_institution_announcement(
  p_subject text,
  p_body text,
  p_audience text,
  p_recipient_ids uuid[],
  p_channel text
)
returns table(announcement_id uuid, recipient_count integer)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sender public.profiles%rowtype;
  v_announcement_id uuid;
  v_count integer;
begin
  select p.* into v_sender
  from public.profiles p
  where p.id = auth.uid() and p.is_active = true
    and p.approval_status = 'approved'
    and p.role in ('admin','super_admin');

  if not found then
    raise exception 'Only an active, approved Admin can send institution announcements.'
      using errcode = '42501';
  end if;
  if p_subject is null or char_length(btrim(p_subject)) not between 1 and 180
     or p_subject ~ E'[\\r\\n]' then
    raise exception 'Subject must be 1–180 characters and contain no line breaks.'
      using errcode = '22023';
  end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 10000 then
    raise exception 'Message must be 1–10000 characters.'
      using errcode = '22023';
  end if;
  if p_audience not in ('all_students','all_instructors','all_learners','selected') then
    raise exception 'Invalid announcement audience.' using errcode = '22023';
  end if;
  if p_channel not in ('in_app','email','both') then
    raise exception 'Invalid delivery channel.' using errcode = '22023';
  end if;
  if p_audience = 'selected' and coalesce(cardinality(p_recipient_ids),0) = 0 then
    raise exception 'Select at least one student or instructor.' using errcode = '22023';
  end if;

  insert into public.institution_announcements(
    organisation_id,sender_profile_id,subject,body,audience,channel
  ) values (
    v_sender.organisation_id,v_sender.id,btrim(p_subject),btrim(p_body),p_audience,p_channel
  ) returning id into v_announcement_id;

  with audience_profiles as (
    select p.id,p.role,lower(p.email) as email,p.full_name
    from public.profiles p
    where p.organisation_id = v_sender.organisation_id
      and p.is_active = true and p.approval_status = 'approved'
      and p.role in ('student','instructor')
      and nullif(btrim(p.email),'') is not null
      and (
        (p_audience = 'all_students' and p.role = 'student')
        or (p_audience = 'all_instructors' and p.role = 'instructor')
        or (p_audience = 'all_learners' and p.role in ('student','instructor'))
        or (p_audience = 'selected' and p.id = any(coalesce(p_recipient_ids,'{}'::uuid[])))
      )
  ), inserted as (
    insert into public.institution_announcement_recipients(
      announcement_id,organisation_id,recipient_profile_id,recipient_role,recipient_email,in_app_enabled
    )
    select v_announcement_id,v_sender.organisation_id,a.id,a.role,a.email,p_channel in ('in_app','both')
    from audience_profiles a
    returning id,recipient_profile_id,recipient_email
  ), queued as (
    insert into public.notification_outbox(
      organisation_id,event_type,entity_id,idempotency_key,recipient_email,payload
    )
    select v_sender.organisation_id,'announcement',v_announcement_id,
      'announcement:'||v_announcement_id::text||':'||i.recipient_profile_id::text,
      i.recipient_email,
      jsonb_build_object('subject',btrim(p_subject),'body',btrim(p_body))
    from inserted i
    where p_channel in ('email','both')
    returning id,idempotency_key
  )
  update public.institution_announcement_recipients r
  set email_outbox_id=q.id
  from queued q
  where r.announcement_id=v_announcement_id
    and q.idempotency_key='announcement:'||v_announcement_id::text||':'||r.recipient_profile_id::text;

  select count(*)::integer into v_count
  from public.institution_announcement_recipients r
  where r.announcement_id=v_announcement_id;

  if v_count = 0 then
    delete from public.institution_announcements where id=v_announcement_id;
    raise exception 'There are no active, approved recipients in the selected audience.'
      using errcode = 'P0002';
  end if;

  return query select v_announcement_id,v_count;
end;
$function$;

create or replace function public.list_announcement_audience(p_role text default 'all')
returns table(profile_id uuid,full_name text,email text,role text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare v_sender public.profiles%rowtype;
begin
  select p.* into v_sender from public.profiles p
  where p.id=auth.uid() and p.is_active=true and p.approval_status='approved'
    and p.role in ('admin','super_admin');
  if not found then raise exception 'Not authorised.' using errcode='42501'; end if;
  if p_role not in ('all','student','instructor') then raise exception 'Invalid role filter.' using errcode='22023'; end if;
  return query
  select p.id,p.full_name,p.email,p.role
  from public.profiles p
  where p.organisation_id=v_sender.organisation_id and p.is_active=true
    and p.approval_status='approved' and p.role in ('student','instructor')
    and nullif(btrim(p.email),'') is not null
    and (p_role='all' or p.role=p_role)
  order by p.role,p.full_name;
end;
$function$;

create or replace function public.list_my_announcement_inbox()
returns table(recipient_id uuid,announcement_id uuid,subject text,body text,sender_name text,created_at timestamptz,read_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $function$
  select r.id,a.id,a.subject,a.body,p.full_name,a.created_at,r.read_at
  from public.institution_announcement_recipients r
  join public.institution_announcements a on a.id=r.announcement_id
  join public.profiles p on p.id=a.sender_profile_id
  where r.recipient_profile_id=auth.uid() and r.in_app_enabled=true
  order by a.created_at desc
  limit 200;
$function$;

create or replace function public.list_my_sent_announcements()
returns table(
  announcement_id uuid,subject text,body text,audience text,channel text,created_at timestamptz,
  recipient_count bigint,in_app_count bigint,email_queued bigint,email_sent bigint,email_failed bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare v_sender public.profiles%rowtype;
begin
  select p.* into v_sender from public.profiles p
  where p.id=auth.uid() and p.is_active=true and p.approval_status='approved'
    and p.role in ('admin','super_admin');
  if not found then raise exception 'Not authorised.' using errcode='42501'; end if;
  return query
  select a.id,a.subject,a.body,a.audience,a.channel,a.created_at,
    count(r.id),
    count(r.id) filter(where r.in_app_enabled),
    count(r.id) filter(where o.status in ('queued','processing')),
    count(r.id) filter(where o.status='sent'),
    count(r.id) filter(where o.status='failed')
  from public.institution_announcements a
  left join public.institution_announcement_recipients r on r.announcement_id=a.id
  left join public.notification_outbox o on o.id=r.email_outbox_id
  where a.sender_profile_id=v_sender.id
  group by a.id
  order by a.created_at desc
  limit 100;
end;
$function$;

revoke all on function public.send_institution_announcement(text,text,text,uuid[],text) from public,anon;
revoke all on function public.list_announcement_audience(text) from public,anon;
revoke all on function public.list_my_announcement_inbox() from public,anon;
revoke all on function public.list_my_sent_announcements() from public,anon;
grant execute on function public.send_institution_announcement(text,text,text,uuid[],text) to authenticated;
grant execute on function public.list_announcement_audience(text) to authenticated;
grant execute on function public.list_my_announcement_inbox() to authenticated;
grant execute on function public.list_my_sent_announcements() to authenticated;

commit;
