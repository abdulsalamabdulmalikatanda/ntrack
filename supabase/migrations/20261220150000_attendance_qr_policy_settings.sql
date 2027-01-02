-- Institution-wide attendance classification and QR check-in timing rules.
ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS attendance_late_after_minutes smallint NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS qr_checkin_early_minutes smallint NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'organisations_attendance_late_after_minutes_check'
      AND conrelid = 'public.organisations'::regclass
  ) THEN
    ALTER TABLE public.organisations
      ADD CONSTRAINT organisations_attendance_late_after_minutes_check
      CHECK (attendance_late_after_minutes BETWEEN 0 AND 120);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'organisations_qr_checkin_early_minutes_check'
      AND conrelid = 'public.organisations'::regclass
  ) THEN
    ALTER TABLE public.organisations
      ADD CONSTRAINT organisations_qr_checkin_early_minutes_check
      CHECK (qr_checkin_early_minutes BETWEEN 0 AND 60);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.update_organisation_attendance_settings(
  p_late_after_minutes smallint,
  p_qr_early_minutes smallint
)
RETURNS TABLE (
  id uuid,
  attendance_late_after_minutes smallint,
  qr_checkin_early_minutes smallint,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_org public.organisations%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.role = 'super_admin'
    AND p.organisation_id IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active, approved Super Admin can update attendance settings.'
      USING ERRCODE = '42501';
  END IF;

  IF p_late_after_minutes IS NULL OR p_late_after_minutes NOT BETWEEN 0 AND 120 THEN
    RAISE EXCEPTION 'Late threshold must be between 0 and 120 minutes.'
      USING ERRCODE = '22023';
  END IF;

  IF p_qr_early_minutes IS NULL OR p_qr_early_minutes NOT BETWEEN 0 AND 60 THEN
    RAISE EXCEPTION 'Early QR check-in must be between 0 and 60 minutes.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.organisations o
  SET attendance_late_after_minutes = p_late_after_minutes,
      qr_checkin_early_minutes = p_qr_early_minutes,
      updated_at = pg_catalog.now()
  WHERE o.id = v_actor.organisation_id
    AND o.is_active = true
  RETURNING * INTO v_org;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The active institution could not be found.'
      USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  VALUES (
    v_org.id, v_actor.id, 'super_admin', 'organisation.attendance_settings_updated',
    'organisation', v_org.id, 'success',
    'Institution attendance and QR timing settings updated.',
    pg_catalog.jsonb_build_object(
      'attendance_late_after_minutes', v_org.attendance_late_after_minutes,
      'qr_checkin_early_minutes', v_org.qr_checkin_early_minutes
    )
  );

  RETURN QUERY SELECT v_org.id, v_org.attendance_late_after_minutes,
    v_org.qr_checkin_early_minutes, v_org.updated_at;
END;
$function$;

REVOKE ALL ON FUNCTION private.update_organisation_attendance_settings(smallint, smallint)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_organisation_attendance_settings(
  p_late_after_minutes smallint,
  p_qr_early_minutes smallint
)
RETURNS TABLE (
  id uuid,
  attendance_late_after_minutes smallint,
  qr_checkin_early_minutes smallint,
  updated_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT * FROM private.update_organisation_attendance_settings(
    p_late_after_minutes, p_qr_early_minutes
  );
$function$;

REVOKE ALL ON FUNCTION public.update_organisation_attendance_settings(smallint, smallint)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_organisation_attendance_settings(smallint, smallint)
  TO authenticated;

-- Permanent institution QR: include scheduled sessions during the configured early window.
CREATE OR REPLACE FUNCTION private.list_student_institution_open_sessions(p_organisation_slug text)
RETURNS TABLE (
  session_id uuid,
  course_code text,
  course_title text,
  section_code text,
  section_name text,
  session_date date,
  starts_at timestamptz,
  ends_at timestamptz,
  already_checked_in boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Please sign in with your approved student account.'
      USING ERRCODE = '28000';
  END IF;

  RETURN QUERY
  SELECT bs.id, c.code, c.title, tb.batch_code, tb.display_name,
         bs.session_date, bs.starts_at, bs.ends_at,
         EXISTS (
           SELECT 1 FROM public.attendance_records ar
           WHERE ar.session_id = bs.id
             AND ar.student_profile_id = v_actor_id
         )
  FROM public.profiles p
  JOIN public.student_profiles sp
    ON sp.profile_id = p.id AND sp.organisation_id = p.organisation_id
  JOIN public.organisations o ON o.id = p.organisation_id
  JOIN public.batch_enrolments e
    ON e.organisation_id = sp.organisation_id
   AND e.student_profile_id = sp.profile_id
  JOIN public.batch_sessions bs
    ON bs.organisation_id = e.organisation_id AND bs.batch_id = e.batch_id
  JOIN public.training_batches tb
    ON tb.organisation_id = bs.organisation_id AND tb.id = bs.batch_id
  JOIN public.courses c
    ON c.organisation_id = tb.organisation_id AND c.id = tb.course_id
  WHERE p.id = v_actor_id
    AND p.role = 'student'
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND sp.status = 'active'
    AND o.slug = p_organisation_slug
    AND o.is_active = true
    AND e.status = 'active'
    AND e.starts_on <= bs.session_date
    AND (e.ends_on IS NULL OR e.ends_on >= bs.session_date)
    AND bs.status IN ('scheduled', 'open')
    AND pg_catalog.now() >= bs.starts_at
      - pg_catalog.make_interval(mins => o.qr_checkin_early_minutes)
    AND pg_catalog.now() < bs.ends_at
  ORDER BY bs.starts_at, c.code;
END;
$function$;

-- Permanent institution QR: enforce early window and derive Present/Late on the server.
CREATE OR REPLACE FUNCTION private.student_check_in_via_institution_qr(
  p_organisation_slug text,
  p_session_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_session public.batch_sessions%ROWTYPE;
  v_late_after smallint;
  v_early_minutes smallint;
  v_now timestamptz := pg_catalog.now();
  v_status text;
  v_record_id uuid;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT bs.* INTO v_session
  FROM public.batch_sessions bs
  JOIN public.organisations o ON o.id = bs.organisation_id
  WHERE bs.id = p_session_id
    AND o.slug = p_organisation_slug
    AND o.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This class session is not available for this institution.'
      USING ERRCODE = '55000';
  END IF;

  SELECT o.attendance_late_after_minutes, o.qr_checkin_early_minutes
  INTO v_late_after, v_early_minutes
  FROM public.organisations o
  WHERE o.id = v_session.organisation_id
    AND o.slug = p_organisation_slug
    AND o.is_active = true;

  IF v_session.status NOT IN ('scheduled', 'open')
     OR v_now < v_session.starts_at
       - pg_catalog.make_interval(mins => v_early_minutes)
     OR v_now >= v_session.ends_at THEN
    RAISE EXCEPTION 'This class is outside the institution QR check-in window.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.student_profiles sp
      ON sp.profile_id = p.id AND sp.organisation_id = p.organisation_id
    JOIN public.batch_enrolments e
      ON e.organisation_id = sp.organisation_id
     AND e.student_profile_id = sp.profile_id
    WHERE p.id = v_actor_id
      AND p.role = 'student'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND sp.status = 'active'
      AND p.organisation_id = v_session.organisation_id
      AND e.batch_id = v_session.batch_id
      AND e.status = 'active'
      AND e.starts_on <= v_session.session_date
      AND (e.ends_on IS NULL OR e.ends_on >= v_session.session_date)
  ) THEN
    RAISE EXCEPTION 'You are not actively enrolled in this class.'
      USING ERRCODE = '42501';
  END IF;

  v_status := CASE
    WHEN v_now > v_session.starts_at
      + pg_catalog.make_interval(mins => v_late_after)
    THEN 'late'
    ELSE 'present'
  END;

  INSERT INTO public.attendance_records (
    organisation_id, session_id, batch_id, student_profile_id,
    attendance_status, check_in_at, check_in_method, checked_in_by
  )
  VALUES (
    v_session.organisation_id, v_session.id, v_session.batch_id, v_actor_id,
    v_status, v_now, 'student_qr', v_actor_id
  )
  ON CONFLICT ON CONSTRAINT attendance_records_session_student_unique DO NOTHING
  RETURNING id INTO v_record_id;

  IF v_record_id IS NULL THEN
    RAISE EXCEPTION 'Attendance has already been recorded for this class session.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id, student_profile_id,
    actor_profile_id, actor_role, action, method, new_status
  )
  VALUES (
    v_session.organisation_id, v_record_id, v_session.id, v_session.batch_id,
    v_actor_id, v_actor_id, 'student', 'check_in', 'student_qr', v_status
  );

  RETURN v_record_id;
END;
$function$;

-- Legacy per-session QR is subject to the same institution timing and late rules.
CREATE OR REPLACE FUNCTION private.student_check_in_with_session_qr(
  p_session_id uuid,
  p_raw_token text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_session public.batch_sessions%ROWTYPE;
  v_token_ok boolean;
  v_late_after smallint;
  v_early_minutes smallint;
  v_now timestamptz := pg_catalog.now();
  v_status text;
  v_record_id uuid;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF p_raw_token IS NULL OR pg_catalog.length(p_raw_token) > 64 THEN
    RAISE EXCEPTION 'Invalid session QR.' USING ERRCODE = '22023';
  END IF;

  SELECT s.* INTO v_session
  FROM public.batch_sessions s
  WHERE s.id = p_session_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This class session is not available for check-in.'
      USING ERRCODE = '55000';
  END IF;

  SELECT o.attendance_late_after_minutes, o.qr_checkin_early_minutes
  INTO v_late_after, v_early_minutes
  FROM public.organisations o
  WHERE o.id = v_session.organisation_id AND o.is_active = true;

  IF v_session.status NOT IN ('scheduled', 'open')
     OR v_now < v_session.starts_at
       - pg_catalog.make_interval(mins => v_early_minutes)
     OR v_now >= v_session.ends_at THEN
    RAISE EXCEPTION 'This class is outside the institution QR check-in window.'
      USING ERRCODE = '55000';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.qr_tokens q
    WHERE q.token_type = 'session_checkin'
      AND q.session_id = p_session_id
      AND q.organisation_id = v_session.organisation_id
      AND q.token_hash = pg_catalog.encode(
        pg_catalog.sha256(pg_catalog.convert_to(p_raw_token, 'UTF8')), 'hex'
      )
      AND q.revoked_at IS NULL
      AND q.expires_at > v_now
  ) INTO v_token_ok;

  IF NOT v_token_ok THEN
    RAISE EXCEPTION 'This session QR is invalid or expired.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.student_profiles sp ON sp.profile_id = p.id
    JOIN public.batch_enrolments e
      ON e.organisation_id = sp.organisation_id
     AND e.student_profile_id = sp.profile_id
    WHERE p.id = v_actor_id
      AND p.role = 'student'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND sp.status = 'active'
      AND e.organisation_id = v_session.organisation_id
      AND e.batch_id = v_session.batch_id
      AND e.status = 'active'
      AND e.starts_on <= v_session.session_date
      AND (e.ends_on IS NULL OR e.ends_on >= v_session.session_date)
  ) THEN
    RAISE EXCEPTION 'You are not actively enrolled in this class.'
      USING ERRCODE = '42501';
  END IF;

  v_status := CASE
    WHEN v_now > v_session.starts_at
      + pg_catalog.make_interval(mins => v_late_after)
    THEN 'late'
    ELSE 'present'
  END;

  INSERT INTO public.attendance_records (
    organisation_id, session_id, batch_id, student_profile_id,
    attendance_status, check_in_at, check_in_method, checked_in_by
  )
  VALUES (
    v_session.organisation_id, v_session.id, v_session.batch_id, v_actor_id,
    v_status, v_now, 'student_qr', v_actor_id
  )
  ON CONFLICT (session_id, student_profile_id) DO NOTHING
  RETURNING id INTO v_record_id;

  IF v_record_id IS NULL THEN
    RAISE EXCEPTION 'Attendance has already been recorded for this session.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id,
    student_profile_id, actor_profile_id, actor_role, action, method, new_status
  )
  VALUES (
    v_session.organisation_id, v_record_id, v_session.id, v_session.batch_id,
    v_actor_id, v_actor_id, 'student', 'check_in', 'student_qr', v_status
  );

  RETURN v_record_id;
END;
$function$;

-- Staff scanning a student ID QR follows the same early and late rules.
CREATE OR REPLACE FUNCTION private.staff_check_in_student(
  p_session_id uuid,
  p_student_profile_id uuid,
  p_method text DEFAULT 'manual',
  p_student_qr_token text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_session public.batch_sessions%ROWTYPE;
  v_record_id uuid;
  v_actor_role text;
  v_token_ok boolean := false;
  v_late_after smallint;
  v_early_minutes smallint;
  v_now timestamptz := pg_catalog.now();
  v_status text := 'present';
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  IF p_method NOT IN ('manual', 'student_id_qr') THEN
    RAISE EXCEPTION 'Use manual or student_id_qr for staff attendance.'
      USING ERRCODE = '22023';
  END IF;

  SELECT s.* INTO v_session
  FROM public.batch_sessions s
  WHERE s.id = p_session_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class session not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_method = 'student_id_qr' THEN
    SELECT o.attendance_late_after_minutes, o.qr_checkin_early_minutes
    INTO v_late_after, v_early_minutes
    FROM public.organisations o
    WHERE o.id = v_session.organisation_id AND o.is_active = true;

    IF v_session.status NOT IN ('scheduled', 'open')
       OR v_now < v_session.starts_at
         - pg_catalog.make_interval(mins => v_early_minutes)
       OR v_now >= v_session.ends_at THEN
      RAISE EXCEPTION 'This class is outside the institution QR check-in window.'
        USING ERRCODE = '55000';
    END IF;
  ELSIF v_session.status <> 'open'
     OR v_now < v_session.starts_at
     OR v_now >= v_session.ends_at THEN
    RAISE EXCEPTION 'This session is not accepting attendance marks.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT private.can_manage_batch_attendance(
    v_session.organisation_id, v_session.batch_id
  ) THEN
    RAISE EXCEPTION 'You are not authorised to mark this class.'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.role INTO v_actor_role
  FROM public.profiles p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF p_method = 'student_id_qr' THEN
    IF p_student_qr_token IS NULL OR pg_catalog.length(p_student_qr_token) > 200 THEN
      RAISE EXCEPTION 'A valid student QR credential is required.'
        USING ERRCODE = '22023';
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.qr_tokens q
      WHERE q.token_type = 'student_identity'
        AND q.student_profile_id = p_student_profile_id
        AND q.organisation_id = v_session.organisation_id
        AND q.token_hash = pg_catalog.encode(
          pg_catalog.sha256(pg_catalog.convert_to(p_student_qr_token, 'UTF8')),
          'hex'
        )
        AND q.revoked_at IS NULL
    ) INTO v_token_ok;

    IF NOT v_token_ok THEN
      RAISE EXCEPTION 'Student QR credential is invalid or revoked.'
        USING ERRCODE = '42501';
    END IF;

    v_status := CASE
      WHEN v_now > v_session.starts_at
        + pg_catalog.make_interval(mins => v_late_after)
      THEN 'late'
      ELSE 'present'
    END;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.student_profiles sp
    JOIN public.profiles p ON p.id = sp.profile_id
    JOIN public.batch_enrolments e
      ON e.organisation_id = sp.organisation_id
     AND e.student_profile_id = sp.profile_id
    WHERE sp.profile_id = p_student_profile_id
      AND sp.organisation_id = v_session.organisation_id
      AND sp.status = 'active'
      AND p.role = 'student'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND e.batch_id = v_session.batch_id
      AND e.status = 'active'
      AND e.starts_on <= v_session.session_date
      AND (e.ends_on IS NULL OR e.ends_on >= v_session.session_date)
  ) THEN
    RAISE EXCEPTION 'Student is not actively enrolled in this class.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.attendance_records (
    organisation_id, session_id, batch_id, student_profile_id,
    attendance_status, check_in_at, check_in_method, checked_in_by
  )
  VALUES (
    v_session.organisation_id, v_session.id, v_session.batch_id,
    p_student_profile_id, v_status, v_now, p_method, v_actor_id
  )
  ON CONFLICT (session_id, student_profile_id) DO NOTHING
  RETURNING id INTO v_record_id;

  IF v_record_id IS NULL THEN
    RAISE EXCEPTION 'Attendance has already been recorded for this session.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id,
    student_profile_id, actor_profile_id, actor_role, action, method, new_status
  )
  VALUES (
    v_session.organisation_id, v_record_id, v_session.id, v_session.batch_id,
    p_student_profile_id, v_actor_id, v_actor_role,
    CASE WHEN p_method = 'manual' THEN 'manual_mark' ELSE 'check_in' END,
    p_method, v_status
  );

  RETURN v_record_id;
END;
$function$;
