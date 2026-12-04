-- OnTells Academy — Migration 0006: batch attendance and historical protection
-- REVIEW DRAFT ONLY. Does not modify legacy attendance or QR token records.
-- Attendance is written only through a restricted service-role RPC that rechecks
-- the authenticated actor, current batch assignment/enrolment, session state and QR token.

BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.batch_sessions') IS NULL
     OR to_regclass('public.batch_enrollments') IS NULL
     OR to_regclass('public.batch_instructors') IS NULL THEN
    RAISE EXCEPTION 'Migration 0006 requires Migrations 0003, 0004 and 0005.';
  END IF;
  IF to_regclass('public.student_qr_tokens') IS NULL THEN
    RAISE EXCEPTION 'Existing student_qr_tokens table is required for staff QR scans.';
  END IF;
END;
$preflight$;

-- Composite keys support tenant-safe, batch-safe attendance references.
ALTER TABLE public.batch_sessions
  ADD CONSTRAINT batch_sessions_organisation_id_id_batch_unique UNIQUE (organisation_id,id,batch_id);
ALTER TABLE public.batch_enrollments
  ADD CONSTRAINT batch_enrollments_organisation_id_id_batch_student_unique
  UNIQUE (organisation_id,id,batch_id,student_id);

CREATE TABLE public.batch_attendance (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  student_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  check_in_at timestamptz,
  check_out_at timestamptz,
  attendance_status text NOT NULL DEFAULT 'present'
    CHECK (attendance_status IN ('present','late','absent','excused')),
  attendance_method text NOT NULL
    CHECK (attendance_method IN ('qr_scan','manual_lookup','student_self','system_absence','admin_correction')),
  is_manual boolean NOT NULL DEFAULT false,
  marked_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  scanned_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_attendance_check_times CHECK (
    check_out_at IS NULL OR (check_in_at IS NOT NULL AND check_out_at >= check_in_at)
  ),
  CONSTRAINT batch_attendance_absence_has_no_checkin CHECK (
    attendance_status NOT IN ('absent') OR check_in_at IS NULL
  ),
  CONSTRAINT batch_attendance_present_requires_checkin CHECK (
    attendance_status NOT IN ('present','late') OR check_in_at IS NOT NULL
  ),
  CONSTRAINT batch_attendance_session_same_batch
    FOREIGN KEY (organisation_id,session_id,batch_id)
    REFERENCES public.batch_sessions(organisation_id,id,batch_id) ON DELETE RESTRICT,
  CONSTRAINT batch_attendance_enrolment_same_batch_student
    FOREIGN KEY (organisation_id,enrollment_id,batch_id,student_id)
    REFERENCES public.batch_enrollments(organisation_id,id,batch_id,student_id) ON DELETE RESTRICT,
  CONSTRAINT batch_attendance_one_per_student_session UNIQUE (session_id,student_id)
);

CREATE INDEX batch_attendance_org_session_idx
  ON public.batch_attendance(organisation_id,session_id);
CREATE INDEX batch_attendance_org_student_idx
  ON public.batch_attendance(organisation_id,student_id,created_at DESC);
CREATE INDEX batch_attendance_status_idx
  ON public.batch_attendance(organisation_id,session_id,attendance_status);

CREATE TABLE public.batch_attendance_audit_logs (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  attendance_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('created','updated')),
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  changes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_attendance_audit_attendance_fk
    FOREIGN KEY (attendance_id) REFERENCES public.batch_attendance(id) ON DELETE RESTRICT
);

CREATE INDEX batch_attendance_audit_attendance_idx
  ON public.batch_attendance_audit_logs(attendance_id,created_at);

-- Audit log trigger: attendance rows are retained; corrections are append-audited.
CREATE OR REPLACE FUNCTION public.audit_batch_attendance_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_changes jsonb;
BEGIN
  IF TG_OP='INSERT' THEN
    v_changes := pg_catalog.jsonb_build_object('new',pg_catalog.to_jsonb(NEW));
    INSERT INTO public.batch_attendance_audit_logs(
      organisation_id,attendance_id,action,actor_profile_id,changes
    ) VALUES (
      NEW.organisation_id,NEW.id,'created',NEW.marked_by_profile_id,v_changes
    );
    RETURN NEW;
  END IF;

  v_changes := pg_catalog.jsonb_build_object(
    'old',pg_catalog.to_jsonb(OLD),
    'new',pg_catalog.to_jsonb(NEW)
  );
  INSERT INTO public.batch_attendance_audit_logs(
    organisation_id,attendance_id,action,actor_profile_id,changes
  ) VALUES (
    NEW.organisation_id,NEW.id,'updated',NEW.marked_by_profile_id,v_changes
  );
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.audit_batch_attendance_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER audit_batch_attendance_changes
  AFTER INSERT OR UPDATE ON public.batch_attendance
  FOR EACH ROW EXECUTE FUNCTION public.audit_batch_attendance_change();

-- Single transaction for student self-service, staff QR scan and manual lookup.
-- p_actor_profile_id must come from the verified JWT profile in the Edge Function;
-- the database independently verifies the actor and their permission.
CREATE OR REPLACE FUNCTION public.record_batch_attendance(
  p_session_id uuid,
  p_student_id uuid,
  p_actor_profile_id uuid,
  p_action text,
  p_method text,
  p_qr_token text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_session record;
  v_student record;
  v_enrolment record;
  v_actor record;
  v_attendance record;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_authorised boolean := false;
  v_status text;
BEGIN
  IF p_actor_profile_id IS NULL OR p_student_id IS NULL OR p_session_id IS NULL THEN
    RAISE EXCEPTION 'Session, student and actor are required.' USING ERRCODE='22023';
  END IF;
  IF p_action NOT IN ('check_in','check_out') THEN
    RAISE EXCEPTION 'Action must be check_in or check_out.' USING ERRCODE='22023';
  END IF;
  IF p_method NOT IN ('qr_scan','manual_lookup','student_self') THEN
    RAISE EXCEPTION 'Unsupported attendance method.' USING ERRCODE='22023';
  END IF;
  IF p_notes IS NOT NULL AND char_length(p_notes)>500 THEN
    RAISE EXCEPTION 'Attendance notes cannot exceed 500 characters.' USING ERRCODE='22023';
  END IF;

  SELECT s.id,s.organisation_id,s.batch_id,s.session_date,s.starts_at,s.ends_at,
         s.late_after_at,s.finalize_at,s.status
    INTO v_session
  FROM public.batch_sessions s
  WHERE s.id=p_session_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session was not found.' USING ERRCODE='P0002';
  END IF;

  SELECT p.id,p.role,p.organisation_id,p.is_active
    INTO v_actor
  FROM public.profiles p
  WHERE p.id=p_actor_profile_id
  FOR SHARE;
  IF NOT FOUND OR v_actor.is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Actor is not active.' USING ERRCODE='42501';
  END IF;

  SELECT st.id,st.profile_id,st.organisation_id,st.is_active
    INTO v_student
  FROM public.students st
  WHERE st.id=p_student_id
    AND st.organisation_id=v_session.organisation_id
  FOR SHARE;
  IF NOT FOUND OR v_student.is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Student was not found or is inactive.' USING ERRCODE='P0002';
  END IF;

  IF p_method='student_self' THEN
    IF v_actor.role IS DISTINCT FROM 'student'
       OR v_actor.id IS DISTINCT FROM v_student.profile_id
       OR v_actor.organisation_id IS DISTINCT FROM v_session.organisation_id THEN
      RAISE EXCEPTION 'Students may only record their own attendance.' USING ERRCODE='42501';
    END IF;
  ELSE
    IF v_actor.role IN ('admin','super_admin') THEN
      IF v_actor.role='admin' AND v_actor.organisation_id IS DISTINCT FROM v_session.organisation_id THEN
        RAISE EXCEPTION 'Administrator is not authorised for this organisation.' USING ERRCODE='42501';
      END IF;
      v_authorised := true;
    ELSIF v_actor.role='teacher' AND v_actor.organisation_id IS NOT DISTINCT FROM v_session.organisation_id THEN
      SELECT EXISTS (
        SELECT 1 FROM public.batch_instructors bi
        WHERE bi.organisation_id=v_session.organisation_id
          AND bi.batch_id=v_session.batch_id
          AND bi.teacher_id IN (
            SELECT t.id FROM public.teachers t
            WHERE t.profile_id=v_actor.id AND t.organisation_id=v_session.organisation_id AND t.is_active=true
          )
          AND bi.is_active=true
      ) INTO v_authorised;
    END IF;
    IF NOT v_authorised THEN
      RAISE EXCEPTION 'Actor is not assigned to this batch.' USING ERRCODE='42501';
    END IF;
    IF p_method='qr_scan' THEN
      IF p_qr_token IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.student_qr_tokens qt
        WHERE qt.student_id=p_student_id AND qt.token=p_qr_token
          AND qt.is_active=true
          AND (qt.expires_at IS NULL OR qt.expires_at>v_now)
          AND qt.revoked_at IS NULL
      ) THEN
        RAISE EXCEPTION 'Student QR token is invalid or expired.' USING ERRCODE='42501';
      END IF;
    ELSIF p_qr_token IS NOT NULL THEN
      RAISE EXCEPTION 'QR token is only accepted for QR scans.' USING ERRCODE='22023';
    END IF;
  END IF;

  SELECT e.id,e.status,e.enrolled_at,e.ended_at
    INTO v_enrolment
  FROM public.batch_enrollments e
  WHERE e.organisation_id=v_session.organisation_id
    AND e.batch_id=v_session.batch_id
    AND e.student_id=p_student_id
    AND (
      (p_action='check_in' AND e.status='active'
       AND e.enrolled_at<=v_session.ends_at
       AND (e.ended_at IS NULL OR e.ended_at>=v_session.starts_at))
      OR
      (p_action='check_out' AND EXISTS (
        SELECT 1 FROM public.batch_attendance existing
        WHERE existing.session_id=p_session_id
          AND existing.student_id=p_student_id
          AND existing.enrollment_id=e.id
      ))
    )
  ORDER BY e.enrolled_at DESC
  LIMIT 1
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student is not actively enrolled in this batch for the session.' USING ERRCODE='42501';
  END IF;

  IF p_action='check_in' THEN
    IF v_session.status IS DISTINCT FROM 'open' OR v_now<v_session.starts_at OR v_now>v_session.ends_at THEN
      RAISE EXCEPTION 'Check-in is available only while the session is open.' USING ERRCODE='55000';
    END IF;
    v_status := CASE WHEN v_now>v_session.late_after_at THEN 'late' ELSE 'present' END;
    INSERT INTO public.batch_attendance(
      organisation_id,session_id,batch_id,student_id,enrollment_id,
      check_in_at,attendance_status,attendance_method,is_manual,
      marked_by_profile_id,scanned_by_profile_id,notes
    ) VALUES (
      v_session.organisation_id,v_session.id,v_session.batch_id,p_student_id,v_enrolment.id,
      v_now,v_status,p_method,p_method='manual_lookup',
      CASE WHEN p_method='student_self' THEN NULL ELSE p_actor_profile_id END,
      CASE WHEN p_method='qr_scan' THEN p_actor_profile_id ELSE NULL END,
      p_notes
    )
    ON CONFLICT(session_id,student_id) DO NOTHING
    RETURNING * INTO v_attendance;

    IF NOT FOUND THEN
      SELECT * INTO v_attendance FROM public.batch_attendance
      WHERE session_id=p_session_id AND student_id=p_student_id
      FOR UPDATE;
      RETURN pg_catalog.jsonb_build_object(
        'attendance_id',v_attendance.id,'attendance_status',v_attendance.attendance_status,
        'check_in_at',v_attendance.check_in_at,'check_out_at',v_attendance.check_out_at,
        'already_recorded',true
      );
    END IF;
  ELSE
    IF v_session.status NOT IN ('open','closed') OR v_now>v_session.finalize_at THEN
      RAISE EXCEPTION 'Check-out window has closed.' USING ERRCODE='55000';
    END IF;
    UPDATE public.batch_attendance
    SET check_out_at=v_now,
        updated_at=v_now,
        notes=CASE WHEN p_notes IS NULL THEN notes ELSE p_notes END
    WHERE session_id=p_session_id AND student_id=p_student_id
      AND check_out_at IS NULL
      AND attendance_status IN ('present','late')
    RETURNING * INTO v_attendance;
    IF NOT FOUND THEN
      SELECT * INTO v_attendance FROM public.batch_attendance
      WHERE session_id=p_session_id AND student_id=p_student_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'No check-in record exists for this student.' USING ERRCODE='P0002';
      END IF;
      RETURN pg_catalog.jsonb_build_object(
        'attendance_id',v_attendance.id,'attendance_status',v_attendance.attendance_status,
        'check_in_at',v_attendance.check_in_at,'check_out_at',v_attendance.check_out_at,
        'already_checked_out',true
      );
    END IF;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'attendance_id',v_attendance.id,'attendance_status',v_attendance.attendance_status,
    'check_in_at',v_attendance.check_in_at,'check_out_at',v_attendance.check_out_at,
    'already_recorded',false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.record_batch_attendance(uuid,uuid,uuid,text,text,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_batch_attendance(uuid,uuid,uuid,text,text,text,text)
  TO service_role;

-- Mark absent only after the session's 15-minute close-out time. Historical
-- enrolments are matched by their effective interval, not current status.
CREATE OR REPLACE FUNCTION public.finalize_batch_absences()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_inserted integer := 0;
BEGIN
  WITH inserted AS (
    INSERT INTO public.batch_attendance(
      organisation_id,session_id,batch_id,student_id,enrollment_id,
      attendance_status,attendance_method,is_manual,notes
    )
    SELECT
      s.organisation_id,s.id,s.batch_id,e.student_id,e.id,
      'absent','system_absence',false,'Automatically recorded after the session close-out window.'
    FROM public.batch_sessions s
    JOIN public.batch_enrollments e
      ON e.organisation_id=s.organisation_id
     AND e.batch_id=s.batch_id
     AND e.enrolled_at<=s.ends_at
     AND (e.ended_at IS NULL OR e.ended_at>=s.starts_at)
    WHERE s.status='finalized'
      AND s.finalize_at<=pg_catalog.clock_timestamp()
      AND NOT EXISTS (
        SELECT 1 FROM public.batch_attendance a
        WHERE a.session_id=s.id AND a.student_id=e.student_id
      )
    ON CONFLICT(session_id,student_id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;
  RETURN v_inserted;
END;
$function$;

REVOKE ALL ON FUNCTION public.finalize_batch_absences() FROM PUBLIC,anon,authenticated,service_role;

-- Cron runs as postgres. Keep this function unavailable to API roles.
DO $cron$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname='ontells-finalize-batch-absences') THEN
    PERFORM cron.schedule(
      'ontells-finalize-batch-absences',
      '* * * * *',
      'SELECT public.finalize_batch_absences();'
    );
  END IF;
END;
$cron$;

-- New attendance and audit tables are not directly exposed to client roles.
ALTER TABLE public.batch_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_attendance_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.batch_attendance,public.batch_attendance_audit_logs
  FROM PUBLIC,anon,authenticated;
GRANT ALL PRIVILEGES ON TABLE public.batch_attendance,public.batch_attendance_audit_logs
  TO service_role;

COMMIT;

-- Legacy attendance, QR tokens, attendance audit logs and class_sessions are untouched.
-- Attendance rows and audit history are protected by ON DELETE RESTRICT.
