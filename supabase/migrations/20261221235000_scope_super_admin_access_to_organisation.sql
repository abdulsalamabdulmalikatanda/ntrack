-- Restrict attendance authority to the actor's own institution.
CREATE OR REPLACE FUNCTION private.can_manage_batch_attendance(
  p_organisation_id uuid,
  p_batch_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.training_batches b
      ON b.id = p_batch_id
     AND b.organisation_id = p_organisation_id
    WHERE p.id = (SELECT auth.uid())
      AND p.is_active = true
      AND p.organisation_id = p_organisation_id
      AND (
        p.role IN ('super_admin', 'admin')
        OR (
          p.role = 'instructor'
          AND EXISTS (
            SELECT 1
            FROM public.batch_instructors bi
            JOIN public.organisations o
              ON o.id = bi.organisation_id
            WHERE bi.organisation_id = p_organisation_id
              AND bi.batch_id = p_batch_id
              AND bi.instructor_profile_id = p.id
              AND bi.status = 'active'
              AND bi.starts_on <= pg_catalog.timezone(o.timezone, pg_catalog.now())::date
              AND (
                bi.ends_on IS NULL
                OR bi.ends_on >= pg_catalog.timezone(o.timezone, pg_catalog.now())::date
              )
          )
        )
      )
  );
$function$;

-- Enforce institution ownership for Super Admin registration reviews
-- at the public RPC boundary while retaining the private review rules.
CREATE OR REPLACE FUNCTION public.review_student_registration(
  p_registration_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS TABLE(registration_id uuid, decision text, student_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
      AND p.is_active = true
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.student_registrations r
      ON r.id = p_registration_id
     AND r.organisation_id = p.organisation_id
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
      AND p.is_active = true
  ) THEN
    RAISE EXCEPTION 'You may review registrations only in your institution.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT *
  FROM private.review_student_registration(
    p_registration_id,
    p_decision,
    p_reason
  );
END;
$function$;

-- Limit attendance session options to the signed-in user's organisation.
CREATE OR REPLACE FUNCTION public.list_attendance_session_options()
RETURNS TABLE(
  session_id uuid,
  batch_id uuid,
  session_date date,
  starts_at timestamp with time zone,
  ends_at timestamp with time zone,
  status text,
  attendance_finalized_at timestamp with time zone,
  course_code text,
  course_title text,
  section_name text,
  instructor_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_role text;
  v_organisation_id uuid;
BEGIN
  SELECT p.role, p.organisation_id
    INTO v_role, v_organisation_id
  FROM public.profiles p
  WHERE p.id = v_actor_id
    AND p.is_active = true;

  IF v_actor_id IS NULL
     OR v_role NOT IN ('admin', 'super_admin', 'instructor')
     OR v_organisation_id IS NULL THEN
    RAISE EXCEPTION 'An active institutional Admin, Super Admin or Instructor account is required.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.batch_id,
    s.session_date,
    s.starts_at,
    s.ends_at,
    s.status,
    s.attendance_finalized_at,
    c.code,
    c.title,
    b.display_name,
    ip.full_name
  FROM public.batch_sessions s
  JOIN public.training_batches b
    ON b.id = s.batch_id
   AND b.organisation_id = s.organisation_id
  JOIN public.courses c
    ON c.id = b.course_id
   AND c.organisation_id = b.organisation_id
  LEFT JOIN public.batch_timetables t
    ON t.id = s.timetable_id
   AND t.organisation_id = s.organisation_id
  LEFT JOIN public.profiles ip
    ON ip.id = t.instructor_profile_id
  WHERE s.organisation_id = v_organisation_id
    AND (
      v_role IN ('super_admin', 'admin')
      OR (
        v_role = 'instructor'
        AND private.can_manage_batch_attendance(s.organisation_id, s.batch_id)
      )
    )
  ORDER BY s.session_date DESC, s.starts_at DESC;
END;
$function$;
