-- One permanent institution QR for every class.
-- The QR identifies the institution; the authenticated student and live timetable
-- determine which currently open, enrolled class session can receive attendance.

CREATE OR REPLACE FUNCTION private.get_institution_attendance_qr_context()
RETURNS TABLE (organisation_slug text, organisation_name text, timezone text)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT o.slug, o.name, o.timezone
  FROM public.profiles AS p
  JOIN public.organisations AS o ON o.id = p.organisation_id
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.role IN ('super_admin', 'admin', 'teacher', 'instructor')
    AND o.is_active = true
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.get_institution_attendance_qr_context()
RETURNS TABLE (organisation_slug text, organisation_name text, timezone text)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT * FROM private.get_institution_attendance_qr_context();
$function$;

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
    RAISE EXCEPTION 'Please sign in with your approved student account.' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY
  SELECT
    bs.id,
    c.code,
    c.title,
    tb.batch_code,
    tb.display_name,
    bs.session_date,
    bs.starts_at,
    bs.ends_at,
    EXISTS (
      SELECT 1
      FROM public.attendance_records AS ar
      WHERE ar.session_id = bs.id
        AND ar.student_profile_id = v_actor_id
    )
  FROM public.profiles AS p
  JOIN public.student_profiles AS sp
    ON sp.profile_id = p.id
   AND sp.organisation_id = p.organisation_id
  JOIN public.organisations AS o
    ON o.id = p.organisation_id
  JOIN public.batch_enrolments AS e
    ON e.organisation_id = sp.organisation_id
   AND e.student_profile_id = sp.profile_id
  JOIN public.batch_sessions AS bs
    ON bs.organisation_id = e.organisation_id
   AND bs.batch_id = e.batch_id
  JOIN public.training_batches AS tb
    ON tb.organisation_id = bs.organisation_id
   AND tb.id = bs.batch_id
  JOIN public.courses AS c
    ON c.organisation_id = tb.organisation_id
   AND c.id = tb.course_id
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
    AND bs.status = 'open'
    AND pg_catalog.now() >= bs.starts_at
    AND pg_catalog.now() < bs.ends_at
  ORDER BY bs.starts_at, c.code;
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_student_institution_open_sessions(p_organisation_slug text)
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
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT * FROM private.list_student_institution_open_sessions(p_organisation_slug);
$function$;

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
  v_record_id uuid;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT bs.* INTO v_session
  FROM public.batch_sessions AS bs
  JOIN public.organisations AS o ON o.id = bs.organisation_id
  WHERE bs.id = p_session_id
    AND o.slug = p_organisation_slug
    AND o.is_active = true;

  IF NOT FOUND OR v_session.status <> 'open'
     OR pg_catalog.now() < v_session.starts_at
     OR pg_catalog.now() >= v_session.ends_at THEN
    RAISE EXCEPTION 'This class session is not currently accepting check-ins.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    JOIN public.student_profiles AS sp
      ON sp.profile_id = p.id
     AND sp.organisation_id = p.organisation_id
    JOIN public.batch_enrolments AS e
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

  INSERT INTO public.attendance_records (
    organisation_id, session_id, batch_id, student_profile_id,
    attendance_status, check_in_at, check_in_method, checked_in_by
  )
  VALUES (
    v_session.organisation_id, v_session.id, v_session.batch_id, v_actor_id,
    'present', pg_catalog.now(), 'student_qr', v_actor_id
  )
  ON CONFLICT ON CONSTRAINT attendance_records_session_student_unique DO NOTHING
  RETURNING id INTO v_record_id;

  IF v_record_id IS NULL THEN
    RAISE EXCEPTION 'Attendance has already been recorded for this class session.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id,
    student_profile_id, actor_profile_id, actor_role, action, method, new_status
  )
  VALUES (
    v_session.organisation_id, v_record_id, v_session.id, v_session.batch_id,
    v_actor_id, v_actor_id, 'student', 'check_in', 'student_qr', 'present'
  );

  RETURN v_record_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.student_check_in_via_institution_qr(
  p_organisation_slug text,
  p_session_id uuid
)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT private.student_check_in_via_institution_qr(p_organisation_slug, p_session_id);
$function$;

REVOKE ALL ON FUNCTION private.get_institution_attendance_qr_context() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.list_student_institution_open_sessions(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.student_check_in_via_institution_qr(text, uuid) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.get_institution_attendance_qr_context() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_student_institution_open_sessions(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.student_check_in_via_institution_qr(text, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_institution_attendance_qr_context() TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_student_institution_open_sessions(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.student_check_in_via_institution_qr(text, uuid) TO authenticated;
