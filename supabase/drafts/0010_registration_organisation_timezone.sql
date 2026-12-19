-- Migration 0010: use each organisation's configured timezone in date-sensitive workflows.
-- Replaces the function created by Draft 0004 without changing its API.
BEGIN;

-- Date defaults cannot safely derive an organisation timezone from a row.
-- Require trusted workflows to supply organisation-local dates explicitly.
ALTER TABLE public.student_profiles
  ALTER COLUMN admission_date DROP DEFAULT;
ALTER TABLE public.batch_instructors
  ALTER COLUMN starts_on DROP DEFAULT;
ALTER TABLE public.batch_enrolments
  ALTER COLUMN starts_on DROP DEFAULT;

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
  v_admission_date date;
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

    v_admission_date := pg_catalog.timezone(v_organisation_timezone, pg_catalog.now())::date;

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
      profile_id, organisation_id, student_number, admission_date
    )
    VALUES (
      v_registration.profile_id,
      v_registration.organisation_id,
      v_student_number,
      v_admission_date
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


CREATE OR REPLACE FUNCTION private.assign_instructor_to_batch(
  p_batch_id uuid,
  p_instructor_profile_id uuid,
  p_assignment_role text DEFAULT 'lead',
  p_starts_on date DEFAULT NULL,
  p_ends_on date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_batch_org uuid;
  v_timezone text;
  v_new_id uuid;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  IF p_assignment_role IS NULL OR p_assignment_role NOT IN ('lead', 'assistant') THEN
    RAISE EXCEPTION 'Assignment role must be lead or assistant.' USING ERRCODE = '22023';
  END IF;

  SELECT p.role, p.organisation_id
    INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only Admin or Super Admin can assign instructors.'
      USING ERRCODE = '42501';
  END IF;

  SELECT b.organisation_id INTO v_batch_org
  FROM public.training_batches AS b
  WHERE b.id = p_batch_id
    AND b.status IN ('planned', 'active')
  FOR UPDATE;

  IF v_batch_org IS NULL THEN
    RAISE EXCEPTION 'Batch not found or not assignable.' USING ERRCODE = 'P0002';
  END IF;

  IF v_actor_role = 'admin' AND v_actor_org IS DISTINCT FROM v_batch_org THEN
    RAISE EXCEPTION 'Admins can manage assignments only in their organisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT o.timezone INTO v_timezone
  FROM public.organisations AS o WHERE o.id = v_batch_org;

  INSERT INTO public.batch_instructors (
    organisation_id, batch_id, instructor_profile_id, assignment_role,
    starts_on, ends_on, assigned_by
  )
  VALUES (
    v_batch_org, p_batch_id, p_instructor_profile_id, p_assignment_role,
    COALESCE(p_starts_on, pg_catalog.timezone(v_timezone, pg_catalog.now())::date),
    p_ends_on, v_actor_id
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$function$;

CREATE OR REPLACE FUNCTION private.enrol_student_in_batch(
  p_student_profile_id uuid,
  p_batch_id uuid,
  p_start_date date DEFAULT NULL,
  p_transfer_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_batch public.training_batches%ROWTYPE;
  v_timezone text;
  v_effective_date date;
  v_student_org uuid;
  v_existing_id uuid;
  v_new_id uuid;
  v_reason text := nullif(pg_catalog.btrim(p_transfer_reason), '');
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT p.role, p.organisation_id
    INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only Admin or Super Admin can enrol or transfer students.'
      USING ERRCODE = '42501';
  END IF;

  SELECT b.* INTO v_batch
  FROM public.training_batches AS b
  WHERE b.id = p_batch_id
  FOR UPDATE;

  IF NOT FOUND OR v_batch.status <> 'active' THEN
    RAISE EXCEPTION 'An active destination batch is required.' USING ERRCODE = 'P0002';
  END IF;

  IF v_actor_role = 'admin' AND v_actor_org IS DISTINCT FROM v_batch.organisation_id THEN
    RAISE EXCEPTION 'Admins can enrol students only in their organisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT o.timezone INTO v_timezone
  FROM public.organisations AS o WHERE o.id = v_batch.organisation_id;
  v_effective_date := COALESCE(p_start_date, pg_catalog.timezone(v_timezone, pg_catalog.now())::date);

  SELECT sp.organisation_id INTO v_student_org
  FROM public.student_profiles AS sp
  WHERE sp.profile_id = p_student_profile_id
    AND sp.status = 'active'
  FOR UPDATE;

  IF v_student_org IS NULL OR v_student_org <> v_batch.organisation_id THEN
    RAISE EXCEPTION 'Active student not found in the destination organisation.'
      USING ERRCODE = '23514';
  END IF;

  SELECT e.id INTO v_existing_id
  FROM public.batch_enrolments AS e
  WHERE e.organisation_id = v_batch.organisation_id
    AND e.student_profile_id = p_student_profile_id
    AND e.course_id = v_batch.course_id
    AND e.status = 'active'
  FOR UPDATE;

  IF v_existing_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.batch_enrolments AS e
      WHERE e.id = v_existing_id AND e.batch_id = p_batch_id
    ) THEN
      RETURN v_existing_id;
    END IF;

    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'A reason is required when transferring a student between batches.'
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.batch_enrolments
    SET status = 'transferred',
        ends_on = v_effective_date,
        end_reason = v_reason
    WHERE id = v_existing_id;
  END IF;

  INSERT INTO public.batch_enrolments (
    organisation_id, batch_id, student_profile_id, course_id,
    status, starts_on, enrolled_by
  )
  VALUES (
    v_batch.organisation_id, p_batch_id, p_student_profile_id,
    v_batch.course_id, 'active', v_effective_date, v_actor_id
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$function$;

COMMIT;
