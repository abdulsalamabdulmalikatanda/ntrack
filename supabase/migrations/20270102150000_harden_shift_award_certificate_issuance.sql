-- Make shift-award certificate issuance safe to retry and keep notification failures
-- from rolling back an otherwise valid certificate.
begin;

create unique index if not exists certificates_attendance_award_result_unique
  on public.certificates(attendance_award_result_id)
  where attendance_award_result_id is not null;

create or replace function public.issue_shift_attendance_award_certificate(
  p_result_id uuid,
  p_signatory_name text,
  p_signatory_designation text
)
returns table(
  certificate_id uuid,
  certificate_number text,
  certificate_title text,
  issued_at timestamptz,
  attendance_percentage numeric
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_result public.attendance_award_results%rowtype;
  v_run public.attendance_award_runs%rowtype;
  v_period public.attendance_award_periods%rowtype;
  v_org public.organisations%rowtype;
  v_student public.profiles%rowtype;
  v_student_number text;
  v_shift_name text;
  v_existing public.certificates%rowtype;
  v_title text;
  v_number text;
  v_issued timestamptz := now();
  v_certificate uuid;
  v_snapshot jsonb;
begin
  if p_result_id is null then
    raise exception 'Select an approved attendance award before issuing a certificate.' using errcode='22023';
  end if;

  if nullif(btrim(p_signatory_name),'') is null
     or nullif(btrim(p_signatory_designation),'') is null then
    raise exception 'Enter the authorised signatory name and designation.' using errcode='22023';
  end if;

  select * into v_profile
  from public.profiles
  where id=v_actor and is_active and deleted_at is null;

  if v_actor is null or not found or v_profile.role not in ('admin','super_admin') then
    raise exception 'Only active Admins and Super Admins can issue certificates.' using errcode='42501';
  end if;

  -- Serialise concurrent clicks for the same award result.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_result_id::text,0));

  select * into v_result
  from public.attendance_award_results
  where id=p_result_id
  for update;

  if not found or not v_result.is_winner or v_result.review_status<>'approved' then
    raise exception 'Only approved attendance award winners can receive certificates.' using errcode='42501';
  end if;

  if v_profile.role='admin' and v_result.organisation_id<>v_profile.organisation_id then
    raise exception 'Award result not found or access denied.' using errcode='42501';
  end if;

  -- A retry returns the existing certificate rather than creating a duplicate.
  select * into v_existing
  from public.certificates
  where attendance_award_result_id=p_result_id
  for update;

  if found then
    if v_existing.status<>'issued' then
      raise exception 'A certificate for this award was previously revoked. Contact the institution administrator.' using errcode='23514';
    end if;
    return query select v_existing.id,v_existing.certificate_number,
      v_existing.certificate_title,v_existing.issued_at,v_existing.attendance_percentage;
    return;
  end if;

  select * into v_run from public.attendance_award_runs where id=v_result.calculation_run_id;
  if not found then raise exception 'The award calculation record could not be found.' using errcode='23503'; end if;

  select * into v_period from public.attendance_award_periods where id=v_run.award_period_id;
  if not found then raise exception 'The attendance award period could not be found.' using errcode='23503'; end if;

  select * into v_org from public.organisations where id=v_result.organisation_id;
  if not found then raise exception 'The institution record could not be found.' using errcode='23503'; end if;

  select * into v_student from public.profiles where id=v_result.student_profile_id;
  if not found then raise exception 'The student profile could not be found.' using errcode='23503'; end if;

  select student_number into v_student_number
  from public.student_profiles
  where profile_id=v_result.student_profile_id
    and organisation_id=v_result.organisation_id;

  if v_student_number is null then
    raise exception 'The student is not linked to this institution.' using errcode='23503';
  end if;

  select name into v_shift_name from public.training_shifts where id=v_result.shift_id;

  v_title:=case v_result.rank_position
    when 1 then 'Outstanding Attendance Award'
    when 2 then 'Excellent Attendance Award'
    else 'Consistent Attendance Award'
  end;

  v_number:='NTL-CERT-'||to_char(v_issued,'YYYY')||'-'||
    upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));

  v_snapshot:=jsonb_build_object(
    'award_name',v_title,
    'description','Awarded for verified attendance, punctuality and consistency during the stated award period.',
    'student_name',v_student.full_name,
    'student_number',v_student_number,
    'institution_name',v_org.name,
    'period_name',v_period.name,
    'from_date',v_period.starts_on,
    'through_date',v_period.ends_on,
    'shift_name',v_shift_name,
    'attendance_percentage',v_result.attendance_percentage,
    'on_time_percentage',v_result.on_time_percentage,
    'consistency_percentage',v_result.consistency_percentage,
    'expected_shift_count',v_result.expected_shift_count,
    'present_count',v_result.present_count,
    'late_count',v_result.late_count,
    'absent_count',v_result.absent_count,
    'excused_count',v_result.excused_count,
    'rank_position',v_result.rank_position,
    'signatory_name',btrim(p_signatory_name),
    'signatory_designation',btrim(p_signatory_designation),
    'award_mode','shift_attendance_period'
  );

  insert into public.certificates(
    organisation_id,student_profile_id,course_id,batch_id,certificate_number,status,issued_at,issued_by,
    attendance_percentage,criteria_snapshot,attendance_award_period_id,attendance_award_result_id,
    certificate_title,signatory_name,signatory_designation,template_key
  )
  values(
    v_result.organisation_id,v_result.student_profile_id,null,null,v_number,'issued',v_issued,v_actor,
    v_result.attendance_percentage,v_snapshot,v_period.id,v_result.id,v_title,
    btrim(p_signatory_name),btrim(p_signatory_designation),'ontells-classic'
  )
  returning id into v_certificate;

  return query select v_certificate,v_number,v_title,v_issued,v_result.attendance_percentage;
end;
$function$;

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
  v_student public.profiles%rowtype;
  v_period_name text;
  v_shift_name text;
  v_email text;
begin
  if new.status <> 'issued' then
    return new;
  end if;

  -- Certificate persistence is authoritative. Notification side-effects must
  -- never roll back a certificate if a notification subsystem is unavailable.
  begin
    select p.role into v_actor_role
    from public.profiles p
    where p.id=new.issued_by;

    if v_actor_role not in ('super_admin','admin','instructor','student') then
      v_actor_role:='system';
    end if;

    select * into v_student
    from public.profiles p
    where p.id=new.student_profile_id;

    insert into public.audit_logs(
      organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,outcome,metadata
    )
    values(
      new.organisation_id,new.issued_by,coalesce(v_actor_role,'system'),
      'certificate.issued','certificate',new.id,'success',
      jsonb_build_object(
        'certificate_number',new.certificate_number,
        'certificate_title',new.certificate_title,
        'award_eligibility_id',new.award_eligibility_id,
        'attendance_award_period_id',new.attendance_award_period_id,
        'attendance_award_result_id',new.attendance_award_result_id
      )
    )
    returning id into v_audit_id;

    select coalesce((
      select pref.enabled
      from public.organisation_notification_preferences pref
      where pref.organisation_id=new.organisation_id
        and pref.event_type='certificate_issued'
    ),true) into v_notifications_enabled;

    if v_notifications_enabled then
      begin
        insert into public.institution_notifications(
          organisation_id,recipient_profile_id,source_audit_log_id,title,message,category,priority
        )
        values(
          new.organisation_id,new.student_profile_id,v_audit_id,
          case when new.attendance_award_period_id is not null
            then 'Congratulations! Your attendance award is approved'
            else 'Your attendance certificate is ready' end,
          case when new.attendance_award_period_id is not null
            then new.certificate_title||' has been approved and issued. Your certificate is now available in Awards & Certificates.'
            else new.certificate_title||' ('||new.certificate_number||') has been issued. Open Awards & Certificates to view and print it.' end,
          'Awards','info'
        )
        on conflict(recipient_profile_id,source_audit_log_id) do nothing;
      exception when others then
        raise warning 'Certificate % was saved, but its in-app notification failed: %',new.id,sqlerrm;
      end;

      v_email:=pg_catalog.lower(pg_catalog.btrim(coalesce(v_student.email,'')));
      if new.attendance_award_period_id is not null
         and v_email<> ''
         and pg_catalog.position('@' in v_email)>1
         and pg_catalog.position('.' in pg_catalog.split_part(v_email,'@',2))>1
         and v_email !~ '[[:space:]<>]' then
        v_period_name:=coalesce(new.criteria_snapshot->>'period_name','the award period');
        v_shift_name:=coalesce(new.criteria_snapshot->>'shift_name','your assigned shift');
        begin
          insert into public.notification_outbox(
            organisation_id,event_type,entity_id,idempotency_key,recipient_email,payload
          )
          values(
            new.organisation_id,'shift_award_approved',new.id,'shift-award-approved:'||new.id::text,
            v_email,
            jsonb_build_object(
              'full_name',v_student.full_name,
              'award_title',new.certificate_title,
              'period_name',v_period_name,
              'shift_name',v_shift_name,
              'issued_at',new.issued_at
            )
          )
          on conflict(idempotency_key) do nothing;
        exception when others then
          raise warning 'Certificate % was saved, but its email notification could not be queued: %',new.id,sqlerrm;
        end;
      end if;
    end if;
  exception when others then
    raise warning 'Certificate % was saved, but notification/audit processing failed: %',new.id,sqlerrm;
  end;

  return new;
end;
$function$;

commit;
