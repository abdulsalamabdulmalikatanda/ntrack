create extension if not exists pg_net;

do $setup$
begin
  if not exists(select 1 from vault.secrets where name='ntrack_notification_scheduler_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'ntrack_notification_scheduler_token',
      'Internal token used only by the scheduled OnTels notification dispatcher');
  end if;
end;
$setup$;

create or replace function public.verify_notification_scheduler_token(p_token text)
returns boolean language sql stable security definer set search_path=''
as $function$
  select exists(select 1 from vault.decrypted_secrets where name='ntrack_notification_scheduler_token' and decrypted_secret=p_token);
$function$;
revoke all on function public.verify_notification_scheduler_token(text) from public,anon,authenticated;
grant execute on function public.verify_notification_scheduler_token(text) to service_role;

create or replace function private.queue_absence_notification()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare v_email text; v_full_name text; v_student_number text; v_course_title text; v_section_name text;
  v_session_date date; v_session_start timestamptz; v_session_end timestamptz;
begin
  if new.attendance_status='absent' and new.finalized_at is not null then
    select pg_catalog.lower(p.email),p.full_name,sp.student_number,c.title,tb.display_name,bs.session_date,bs.starts_at,bs.ends_at
      into v_email,v_full_name,v_student_number,v_course_title,v_section_name,v_session_date,v_session_start,v_session_end
    from public.profiles p join public.student_profiles sp on sp.profile_id=p.id and sp.organisation_id=new.organisation_id
    join public.training_batches tb on tb.id=new.batch_id and tb.organisation_id=new.organisation_id
    join public.courses c on c.id=tb.course_id and c.organisation_id=new.organisation_id
    join public.batch_sessions bs on bs.id=new.session_id and bs.batch_id=new.batch_id
    where p.id=new.student_profile_id and p.role='student' and p.is_active=true and nullif(pg_catalog.btrim(p.email),'') is not null;
    if v_email is not null then
      insert into public.notification_outbox(organisation_id,event_type,entity_id,idempotency_key,recipient_email,payload)
      values(new.organisation_id,'student_absence',new.id,'attendance-absence:'||new.id::text,v_email,
        pg_catalog.jsonb_build_object('full_name',v_full_name,'student_number',v_student_number,'course_title',v_course_title,
          'section_name',v_section_name,'session_date',v_session_date,'session_start',v_session_start,'session_end',v_session_end))
      on conflict(idempotency_key) do update
      set status='queued',attempt_count=0,next_attempt_at=pg_catalog.now(),processing_started_at=null,sent_at=null,
        provider_message_id=null,last_error_code=null,updated_at=pg_catalog.now()
      where public.notification_outbox.status='cancelled';
    end if;
  else
    update public.notification_outbox set status='cancelled',processing_started_at=null,updated_at=pg_catalog.now()
    where event_type='student_absence' and entity_id=new.id and status in ('queued','failed');
  end if;
  return new;
end;
$function$;

drop trigger if exists attendance_queue_absence_notification on public.attendance_records;
create trigger attendance_queue_absence_notification after insert or update of attendance_status,finalized_at
on public.attendance_records for each row execute function private.queue_absence_notification();

do $schedule$
declare v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname='ntrack-notification-dispatch';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule('ntrack-notification-dispatch','* * * * *',$command$
    select net.http_post(
      url:='https://knnyitasoeenacazwiqx.supabase.co/functions/v1/notification-scheduler',
      headers:=jsonb_build_object('Content-Type','application/json','x-notification-scheduler-token',
        (select decrypted_secret from vault.decrypted_secrets where name='ntrack_notification_scheduler_token')),
      body:=jsonb_build_object('limit',10),timeout_milliseconds:=10000
    );
  $command$);
end;
$schedule$;
