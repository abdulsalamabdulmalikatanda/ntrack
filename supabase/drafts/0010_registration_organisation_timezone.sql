-- Migration 0010: use each organisation's configured timezone in registration review.
-- Replaces the function created by Draft 0004 without changing its API.
BEGIN;

CREATE OR REPLACE FUNCTION private.review_student_registration(
  p_registration_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS TABLE (registration_id uuid, decision text, student_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_actor_org uuid;
  v_registration public.student_registrations%ROWTYPE;
  v_student public.profiles%ROWTYPE;
  v_year smallint;
  v_organisation_timezone text;
  v_sequence bigint;
  v_student_number text;
  v_reason text;
BEGIN
  v_actor_id := (SELECT auth.uid());
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.'
      USING ERRCODE = '28000';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decision must be approve or reject.'
      USING ERRCODE = '22023';
  END IF;

  v_reason := nullif(pg_catalog.btrim(p_reason), '');
  IF p_decision = 'reject' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A reason is required when rejecting a registration.'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.role, p.organisation_id
    INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id
    AND p.is_active = true;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin', 'instructor') THEN
    RAISE EXCEPTION 'You are not authorised to review student registrations.'
      USING ERRCODE = '42501';
  END IF;

  SELECT r.*
    INTO v_registration
  FROM public.student_registrations AS r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_actor_role IN ('admin', 'instructor')
     AND (v_actor_org IS NULL OR v_actor_org <> v_registration.organisation_id) THEN
    RAISE EXCEPTION 'You may review registrations only in your organisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT o.timezone INTO v_organisation_timezone
  FROM public.organisations AS o
  WHERE o.id = v_registration.organisation_id;

  IF v_organisation_timezone IS NULL THEN
    RAISE EXCEPTION 'The organisation timezone is not configured.'
      USING ERRCODE = '23514';
  END IF;

  IF v_actor_role = 'instructor' AND NOT EXISTS (
    SELECT 1
    FROM public.student_registration_courses AS src
    JOIN public.training_batches AS b
      ON b.organisation_id = src.organisation_id
     AND b.course_id = src.course_id
    JOIN public.batch_instructors AS bi
      ON bi.organisation_id = b.organisation_id
     AND bi.batch_id = b.id
    WHERE src.registration_id = v_registration.id
      AND bi.instructor_profile_id = v_actor_id
      AND bi.status = 'active'
      AND bi.starts_on <= (pg_catalog.timezone(v_organisation_timezone, pg_catalog.now())::date)
      AND (bi.ends_on IS NULL OR bi.ends_on >= (pg_catalog.timezone(v_organisation_timezone, pg_catalog.now())::date))
      AND b.status IN ('planned', 'active')
  ) THEN
    RAISE EXCEPTION 'You may review only students selecting courses in batches assigned to you.'
      USING ERRCODE = '42501';
  END IF;

  IF v_registration.status NOT IN ('pending', 'review_required') THEN
    RAISE EXCEPTION 'Only pending or review-required registrations can be reviewed.'
      USING ERRCODE = '55000';
  END IF;

  SELECT p.*
    INTO v_student
  FROM public.profiles AS p
  WHERE p.id = v_registration.profile_id
    AND p.role = 'student'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The registration does not belong to a student profile.'
      USING ERRCODE = '23514';
  END IF;

  IF p_decision = 'approve' THEN
    IF v_student.phone IS NULL
       OR nullif(pg_catalog.btrim(v_registration.programme_name), '') IS NULL
       OR pg_catalog.cardinality(v_registration.selected_course_names) = 0 THEN
      RAISE EXCEPTION 'Complete phone, programme and at least one course before approval.'
        USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.student_profiles AS sp
      WHERE sp.profile_id = v_registration.profile_id
    ) THEN
      RAISE EXCEPTION 'A student identity already exists for this registration.'
        USING ERRCODE = '23505';
    END IF;

    v_year := (
      EXTRACT(
        year FROM pg_catalog.timezone(v_organisation_timezone, pg_catalog.now())
      )::integer % 100
    )::smallint;

    INSERT INTO private.student_number_counters (admission_year, last_value)
    VALUES (v_year, 1)
    ON CONFLICT (admission_year)
    DO UPDATE SET last_value = private.student_number_counters.last_value + 1
    RETURNING last_value INTO v_sequence;

    v_student_number := 'ONT-'
      || pg_catalog.lpad(v_year::text, 2, '0')
      || '-'
      || pg_catalog.lpad(v_sequence::text, 3, '0');

    INSERT INTO public.student_profiles (
      profile_id, organisation_id, student_number
    )
    VALUES (
      v_registration.profile_id,
      v_registration.organisation_id,
      v_student_number
    );

    UPDATE public.student_registrations
    SET status = 'approved',
        reviewed_by = v_actor_id,
        reviewed_at = pg_catalog.now(),
        rejection_reason = NULL
    WHERE id = v_registration.id;

    UPDATE public.profiles
    SET approval_status = 'approved',
        approval_reviewed_by = v_actor_id,
        approval_reviewed_at = pg_catalog.now(),
        approval_rejection_reason = NULL
    WHERE id = v_registration.profile_id;

    INSERT INTO public.student_registration_reviews (
      registration_id, organisation_id, actor_profile_id, actor_role,
      previous_status, new_status, student_number
    )
    VALUES (
      v_registration.id, v_registration.organisation_id, v_actor_id,
      v_actor_role, v_registration.status, 'approved', v_student_number
    );

    RETURN QUERY SELECT v_registration.id, 'approved'::text, v_student_number;
  ELSE
    UPDATE public.student_registrations
    SET status = 'rejected',
        reviewed_by = v_actor_id,
        reviewed_at = pg_catalog.now(),
        rejection_reason = v_reason
    WHERE id = v_registration.id;

    UPDATE public.profiles
    SET approval_status = 'rejected',
        approval_reviewed_by = v_actor_id,
        approval_reviewed_at = pg_catalog.now(),
        approval_rejection_reason = v_reason
    WHERE id = v_registration.profile_id;

    INSERT INTO public.student_registration_reviews (
      registration_id, organisation_id, actor_profile_id, actor_role,
      previous_status, new_status, reason
    )
    VALUES (
      v_registration.id, v_registration.organisation_id, v_actor_id,
      v_actor_role, v_registration.status, 'rejected', v_reason
    );

    RETURN QUERY SELECT v_registration.id, 'rejected'::text, NULL::text;
  END IF;
END;
$function$;

COMMIT;
