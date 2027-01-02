-- Automated shift attendance award calculation and notifications.
-- Applied to the OnTels Academy Supabase project after verification.
BEGIN;

ALTER TABLE public.notification_outbox
  DROP CONSTRAINT IF EXISTS notification_outbox_event_type_check;
ALTER TABLE public.notification_outbox
  ADD CONSTRAINT notification_outbox_event_type_check
  CHECK (event_type = ANY (ARRAY[
    'student_approved'::text,'student_rejected'::text,'student_absence'::text,
    'announcement'::text,'shift_awards_ready'::text,'shift_award_approved'::text
  ]));

CREATE OR REPLACE FUNCTION private.calculate_shift_attendance_awards_internal(
  p_award_period_id uuid,p_actor uuid,p_system boolean DEFAULT false
)
RETURNS TABLE(calculation_run_id uuid,result_count integer,winner_count integer,from_date date,through_date date)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_period public.attendance_award_periods%ROWTYPE;
  v_org public.organisations%ROWTYPE;
  v_run uuid; v_count integer; v_winners integer;
BEGIN
  IF p_system THEN
    IF p_actor IS NOT NULL THEN RAISE EXCEPTION 'System calculations cannot impersonate a user.' USING ERRCODE='42501'; END IF;
  ELSE
    SELECT * INTO v_profile FROM public.profiles WHERE id=p_actor AND is_active AND deleted_at IS NULL;
    IF p_actor IS NULL OR NOT FOUND OR v_profile.role NOT IN ('admin','super_admin') THEN
      RAISE EXCEPTION 'Only active Admins and Super Admins can calculate attendance awards.' USING ERRCODE='42501';
    END IF;
  END IF;
  SELECT * INTO v_period FROM public.attendance_award_periods WHERE id=p_award_period_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Award period not found or access denied.' USING ERRCODE='42501'; END IF;
  IF NOT p_system AND v_profile.role='admin' AND v_period.organisation_id<>v_profile.organisation_id THEN
    RAISE EXCEPTION 'Award period not found or access denied.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_org FROM public.organisations WHERE id=v_period.organisation_id;
  IF (now() AT TIME ZONE coalesce(nullif(v_org.timezone,''),'Africa/Lagos'))::date<=v_period.ends_on THEN
    RAISE EXCEPTION 'This award period has not ended yet.' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM public.attendance_award_runs WHERE award_period_id=v_period.id) THEN
    RAISE EXCEPTION 'This award period has already been calculated.' USING ERRCODE='23505';
  END IF;
  INSERT INTO public.attendance_award_runs(
    organisation_id,award_period_id,from_date,through_date,criteria_snapshot,calculated_by
  ) VALUES (
    v_period.organisation_id,v_period.id,v_period.starts_on,v_period.ends_on,
    jsonb_build_object(
      'ranking','within_each_shift:attendance_percentage_desc,on_time_percentage_desc,weekly_consistency_desc,stable_student_profile_id_tiebreak',
      'winner_limit_per_shift',2,'minimum_expected_shifts',v_period.minimum_expected_shifts,
      'shift_schedule_snapshot',v_period.shift_schedule_snapshot,
      'calculation_mode',CASE WHEN p_system THEN 'scheduled_system' ELSE 'administrator' END
    ),p_actor
  ) RETURNING id INTO v_run;

  WITH shift_config AS (
    SELECT (x->>'shift_id')::uuid shift_id,
      ARRAY(SELECT jsonb_array_elements_text(x->'operating_days')::smallint) operating_days,
      (x->>'start_time')::time start_time
    FROM jsonb_array_elements(v_period.shift_schedule_snapshot) x
    WHERE x->'operating_days' IS NOT NULL AND x->>'start_time' IS NOT NULL
  ), expected AS (
    SELECT a.student_profile_id,s.id shift_id,d::date attendance_date
    FROM public.student_shift_assignments a
    JOIN public.training_shifts s ON s.id=a.shift_id AND s.organisation_id=a.organisation_id
    JOIN shift_config cfg ON cfg.shift_id=s.id
    CROSS JOIN public.organisations o
    CROSS JOIN LATERAL generate_series(v_period.starts_on::timestamp,v_period.ends_on::timestamp,interval '1 day') d
    WHERE o.id=a.organisation_id AND a.organisation_id=v_period.organisation_id
      AND extract(isodow FROM d)::smallint=ANY(cfg.operating_days)
      AND (d::date+cfg.start_time) AT TIME ZONE o.timezone>=a.assigned_at
      AND (a.ended_at IS NULL OR (d::date+cfg.start_time) AT TIME ZONE o.timezone<a.ended_at)
      AND NOT EXISTS(SELECT 1 FROM public.attendance_shift_closures c
        WHERE c.organisation_id=a.organisation_id AND c.shift_id=s.id AND c.closure_date=d::date)
      AND EXISTS(SELECT 1 FROM public.profiles p JOIN public.student_profiles sp ON sp.profile_id=p.id
        WHERE p.id=a.student_profile_id AND p.organisation_id=a.organisation_id AND p.role='student'
          AND p.is_active AND p.approval_status='approved' AND p.deleted_at IS NULL AND sp.status='active')
  ), attendance_rows AS (
    SELECT e.student_profile_id,e.shift_id,e.attendance_date,
      (ar.attendance_status IS DISTINCT FROM 'excused') counts_as_expected,
      coalesce(ar.attendance_status,'absent') attendance_status
    FROM expected e LEFT JOIN public.shift_attendance_records ar
      ON ar.organisation_id=v_period.organisation_id AND ar.student_profile_id=e.student_profile_id
      AND ar.shift_id=e.shift_id AND ar.attendance_date=e.attendance_date
  ), per_student AS (
    SELECT student_profile_id,shift_id,
      count(*) FILTER(WHERE counts_as_expected)::integer expected_count,
      count(*) FILTER(WHERE attendance_status='present')::integer present_count,
      count(*) FILTER(WHERE attendance_status='late')::integer late_count,
      count(*) FILTER(WHERE attendance_status='absent' AND counts_as_expected)::integer absent_count,
      count(*) FILTER(WHERE attendance_status='excused')::integer excused_count,
      count(*) FILTER(WHERE attendance_status IN ('present','late'))::integer attended_count,
      count(*) FILTER(WHERE attendance_status='present')::integer on_time_count
    FROM attendance_rows GROUP BY student_profile_id,shift_id
  ), weekly AS (
    SELECT student_profile_id,shift_id,date_trunc('week',attendance_date)::date week_start,
      count(*) FILTER(WHERE counts_as_expected)::integer expected_week,
      count(*) FILTER(WHERE counts_as_expected AND attendance_status IN ('present','late'))::integer attended_week
    FROM attendance_rows GROUP BY student_profile_id,shift_id,date_trunc('week',attendance_date)::date
  ), weekly_score AS (
    SELECT student_profile_id,shift_id,
      round(100.0*count(*) FILTER(WHERE expected_week>0 AND attended_week::numeric/expected_week>=0.8)
        /nullif(count(*) FILTER(WHERE expected_week>0),0),2) consistency_pct
    FROM weekly GROUP BY student_profile_id,shift_id
  ), scored AS (
    SELECT ps.*,
      CASE WHEN expected_count=0 THEN 0 ELSE round(attended_count::numeric/expected_count*100,2) END attendance_pct,
      CASE WHEN attended_count=0 THEN 0 ELSE round(on_time_count::numeric/attended_count*100,2) END on_time_pct,
      coalesce(ws.consistency_pct,0) consistency_pct
    FROM per_student ps LEFT JOIN weekly_score ws USING(student_profile_id,shift_id)
  ), ranked AS (
    SELECT s.*,row_number() OVER(PARTITION BY shift_id
      ORDER BY attendance_pct DESC,on_time_pct DESC,consistency_pct DESC,student_profile_id)::integer position
    FROM scored s WHERE expected_count>=v_period.minimum_expected_shifts
  )
  INSERT INTO public.attendance_award_results(
    organisation_id,calculation_run_id,student_profile_id,shift_id,expected_shift_count,
    present_count,late_count,absent_count,excused_count,attendance_percentage,
    on_time_percentage,consistency_percentage,rank_position,is_winner
  )
  SELECT v_period.organisation_id,v_run,r.student_profile_id,r.shift_id,r.expected_count,
    r.present_count,r.late_count,r.absent_count,r.excused_count,r.attendance_pct,
    r.on_time_pct,r.consistency_pct,r.position,r.position<=2 FROM ranked r;

  GET DIAGNOSTICS v_count=ROW_COUNT;
  SELECT count(*) INTO v_winners FROM public.attendance_award_results
    WHERE attendance_award_results.calculation_run_id=v_run AND is_winner;
  UPDATE public.attendance_award_runs SET result_count=v_count WHERE id=v_run;
  UPDATE public.attendance_award_periods SET status='ready_for_review' WHERE id=v_period.id;
  RETURN QUERY SELECT v_run,v_count,v_winners,v_period.starts_on,v_period.ends_on;
END;
$function$;

REVOKE ALL ON FUNCTION private.calculate_shift_attendance_awards_internal(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.calculate_shift_attendance_awards_internal(uuid,uuid,boolean) TO postgres,service_role;

CREATE OR REPLACE FUNCTION public.calculate_shift_attendance_awards(p_award_period_id uuid)
RETURNS TABLE(calculation_run_id uuid,result_count integer,winner_count integer,from_date date,through_date date)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_actor uuid:=(SELECT auth.uid()); v_profile public.profiles%ROWTYPE;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id=v_actor AND is_active AND deleted_at IS NULL;
  IF v_actor IS NULL OR NOT FOUND OR v_profile.role NOT IN ('admin','super_admin') THEN
    RAISE EXCEPTION 'Only active Admins and Super Admins can calculate attendance awards.' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT * FROM private.calculate_shift_attendance_awards_internal(p_award_period_id,v_actor,false);
END;
$function$;

CREATE OR REPLACE FUNCTION private.process_due_attendance_award_periods(p_at timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_period record; v_result record; v_audit_id uuid; v_processed integer:=0; v_failed integer:=0;
BEGIN
  FOR v_period IN
    SELECT p.id,p.organisation_id,p.name,p.starts_on,p.ends_on,
      coalesce(nullif(o.timezone,''),'Africa/Lagos') timezone
    FROM public.attendance_award_periods p JOIN public.organisations o ON o.id=p.organisation_id
    WHERE p.status IN ('active','scheduled')
      AND p.ends_on<(p_at AT TIME ZONE coalesce(nullif(o.timezone,''),'Africa/Lagos'))::date
      AND NOT EXISTS(SELECT 1 FROM public.attendance_award_runs r WHERE r.award_period_id=p.id)
    ORDER BY p.ends_on,p.organisation_id
  LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_period.id::text,0));
    IF EXISTS(SELECT 1 FROM public.attendance_award_runs r WHERE r.award_period_id=v_period.id) THEN CONTINUE; END IF;
    BEGIN
      SELECT * INTO v_result FROM private.calculate_shift_attendance_awards_internal(v_period.id,NULL,true);
      INSERT INTO public.audit_logs(
        organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,outcome,metadata
      ) VALUES (
        v_period.organisation_id,NULL,'system','attendance_award.ready_for_review',
        'attendance_award_run',v_result.calculation_run_id,'success',
        jsonb_build_object('award_period_id',v_period.id,'period_name',v_period.name,
          'winner_count',v_result.winner_count,'result_count',v_result.result_count,'automated',true)
      ) RETURNING id INTO v_audit_id;
      INSERT INTO public.institution_notifications(
        organisation_id,recipient_profile_id,source_audit_log_id,title,message,category,priority
      )
      SELECT v_period.organisation_id,p.id,v_audit_id,
        CASE WHEN v_result.winner_count>0 THEN 'Attendance awards ready for approval'
          ELSE 'Attendance award period completed' END,
        CASE WHEN v_result.winner_count>0
          THEN 'The '||v_period.name||' attendance award period has ended. NTrack has calculated '||
            v_result.winner_count||' award position(s) for review and approval.'
          ELSE 'The '||v_period.name||' attendance award period has ended, but no students met the minimum eligibility requirement.' END,
        'Awards','info'
      FROM public.profiles p
      WHERE p.organisation_id=v_period.organisation_id AND p.role IN ('admin','super_admin')
        AND p.is_active=true AND p.deleted_at IS NULL
      ON CONFLICT(recipient_profile_id,source_audit_log_id) DO NOTHING;
      INSERT INTO public.notification_outbox(
        organisation_id,event_type,entity_id,idempotency_key,recipient_email,payload
      )
      SELECT v_period.organisation_id,'shift_awards_ready',v_result.calculation_run_id,
        'shift-awards-ready:'||v_result.calculation_run_id::text||':'||p.id::text,
        pg_catalog.lower(pg_catalog.btrim(p.email)),
        jsonb_build_object('full_name',p.full_name,'period_name',v_period.name,
          'period_start',v_period.starts_on,'period_end',v_period.ends_on,
          'winner_count',v_result.winner_count,'result_count',v_result.result_count)
      FROM public.profiles p
      WHERE p.organisation_id=v_period.organisation_id AND p.role IN ('admin','super_admin')
        AND p.is_active=true AND p.deleted_at IS NULL
        AND nullif(pg_catalog.btrim(p.email),'') IS NOT NULL
        AND p.email ~* '^[^@[:space:]<>]+@[^@[:space:]<>]+\.[^@[:space:]<>]+$'
      ON CONFLICT(idempotency_key) DO NOTHING;
      v_processed:=v_processed+1;
    EXCEPTION WHEN OTHERS THEN
      v_failed:=v_failed+1;
      RAISE WARNING 'Attendance award automation failed for period %: %',v_period.id,sqlerrm;
    END;
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('processed_count',v_processed,'failed_count',v_failed,'ran_at',p_at);
END;
$function$;

REVOKE ALL ON FUNCTION private.process_due_attendance_award_periods(timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.process_due_attendance_award_periods(timestamptz) TO postgres,service_role;

CREATE OR REPLACE FUNCTION private.notify_student_certificate_issued()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE
  v_actor_role text; v_audit_id uuid; v_notifications_enabled boolean;
  v_student public.profiles%ROWTYPE; v_period_name text; v_shift_name text;
BEGIN
  IF NEW.status<>'issued' THEN RETURN NEW; END IF;
  SELECT p.role INTO v_actor_role FROM public.profiles p WHERE p.id=NEW.issued_by;
  IF v_actor_role NOT IN ('super_admin','admin','instructor','student') THEN v_actor_role:='system'; END IF;
  SELECT * INTO v_student FROM public.profiles p WHERE p.id=NEW.student_profile_id;
  INSERT INTO public.audit_logs(
    organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,outcome,metadata
  ) VALUES (
    NEW.organisation_id,NEW.issued_by,coalesce(v_actor_role,'system'),
    'certificate.issued','certificate',NEW.id,'success',
    jsonb_build_object('certificate_number',NEW.certificate_number,
      'certificate_title',NEW.certificate_title,'award_eligibility_id',NEW.award_eligibility_id,
      'attendance_award_period_id',NEW.attendance_award_period_id)
  ) RETURNING id INTO v_audit_id;
  SELECT coalesce((SELECT pref.enabled FROM public.organisation_notification_preferences pref
    WHERE pref.organisation_id=NEW.organisation_id AND pref.event_type='certificate_issued'),true)
  INTO v_notifications_enabled;
  IF v_notifications_enabled THEN
    INSERT INTO public.institution_notifications(
      organisation_id,recipient_profile_id,source_audit_log_id,title,message,category,priority
    ) VALUES (
      NEW.organisation_id,NEW.student_profile_id,v_audit_id,
      CASE WHEN NEW.attendance_award_period_id IS NOT NULL
        THEN 'Congratulations! Your attendance award is approved' ELSE 'Your attendance certificate is ready' END,
      CASE WHEN NEW.attendance_award_period_id IS NOT NULL
        THEN NEW.certificate_title||' has been approved and issued. Your certificate is now available in Awards & Certificates.'
        ELSE NEW.certificate_title||' ('||NEW.certificate_number||') has been issued. Open Awards & Certificates to view and print it.' END,
      'Awards','info'
    );
    IF NEW.attendance_award_period_id IS NOT NULL
      AND nullif(pg_catalog.btrim(v_student.email),'') IS NOT NULL
      AND v_student.email ~* '^[^@[:space:]<>]+@[^@[:space:]<>]+\.[^@[:space:]<>]+$' THEN
      v_period_name:=coalesce(NEW.criteria_snapshot->>'period_name','the award period');
      v_shift_name:=coalesce(NEW.criteria_snapshot->>'shift_name','your assigned shift');
      INSERT INTO public.notification_outbox(
        organisation_id,event_type,entity_id,idempotency_key,recipient_email,payload
      ) VALUES (
        NEW.organisation_id,'shift_award_approved',NEW.id,'shift-award-approved:'||NEW.id::text,
        pg_catalog.lower(pg_catalog.btrim(v_student.email)),
        jsonb_build_object('full_name',v_student.full_name,'award_title',NEW.certificate_title,
          'period_name',v_period_name,'shift_name',v_shift_name,'issued_at',NEW.issued_at)
      ) ON CONFLICT(idempotency_key) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname='ntrack-process-due-attendance-awards';
SELECT cron.schedule('ntrack-process-due-attendance-awards','20 0 * * *',
  'select private.process_due_attendance_award_periods();');

COMMIT;
