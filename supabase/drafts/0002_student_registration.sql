-- OnTels Academy — Student registration and approval (Draft 0002)
-- TARGET: clean project knnyitasoeenacazwiqx, after Draft 0001 only.
-- REVIEW DRAFT: do not apply until the complete migration sequence is reviewed.
-- Instructor review is intentionally deferred until batch/course assignments exist
-- in Draft 0004. This migration grants review authority only to Admin and Super Admin.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Student-specific identity is created only after approval
-- ---------------------------------------------------------------------------

CREATE TABLE public.student_profiles (
  profile_id uuid PRIMARY KEY
    REFERENCES public.profiles(id) ON DELETE RESTRICT,
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  student_number text NOT NULL UNIQUE
    CHECK (student_number ~ '^ONT-[0-9]{2}-[0-9]{3,}$'),
  admission_date date NOT NULL DEFAULT
    (pg_catalog.timezone('Africa/Lagos', pg_catalog.now())::date),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'graduated', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX student_profiles_organisation_idx
  ON public.student_profiles (organisation_id, status);

ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY student_profiles_read_self
  ON public.student_profiles
  FOR SELECT TO authenticated
  USING (profile_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.student_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.student_profiles TO authenticated;
GRANT ALL ON TABLE public.student_profiles TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Atomic per-admission-year student number counter
-- ---------------------------------------------------------------------------
-- The counter is private and cannot be read or changed by browser clients.
-- The upsert takes a row lock, so concurrent approvals cannot duplicate IDs.

CREATE TABLE private.student_number_counters (
  admission_year smallint PRIMARY KEY
    CHECK (admission_year BETWEEN 0 AND 99),
  last_value bigint NOT NULL CHECK (last_value >= 1)
);

REVOKE ALL ON TABLE private.student_number_counters
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE private.student_number_counters TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Append-only review history
-- ---------------------------------------------------------------------------

CREATE TABLE public.student_registration_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id uuid NOT NULL
    REFERENCES public.student_registrations(id) ON DELETE RESTRICT,
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  actor_profile_id uuid NOT NULL
    REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'super_admin')),
  previous_status text NOT NULL
    CHECK (previous_status IN ('incomplete', 'pending', 'review_required')),
  new_status text NOT NULL CHECK (new_status IN ('approved', 'rejected')),
  reason text,
  student_number text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT review_rejection_reason_required CHECK (
    new_status <> 'rejected' OR nullif(pg_catalog.btrim(reason), '') IS NOT NULL
  ),
  CONSTRAINT review_student_number_consistent CHECK (
    (new_status = 'approved' AND student_number IS NOT NULL)
    OR (new_status = 'rejected' AND student_number IS NULL)
  )
);

CREATE INDEX student_registration_reviews_registration_idx
  ON public.student_registration_reviews (registration_id, created_at DESC);

ALTER TABLE public.student_registration_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY student_registration_reviews_read_own
  ON public.student_registration_reviews
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.student_registrations AS r
      WHERE r.id = registration_id
        AND r.profile_id = (SELECT auth.uid())
    )
  );

REVOKE ALL ON TABLE public.student_registration_reviews
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.student_registration_reviews TO authenticated;
GRANT ALL ON TABLE public.student_registration_reviews TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Trusted review operation
-- ---------------------------------------------------------------------------
-- The caller identity is always auth.uid(). No caller-supplied actor, role or
-- organisation values are accepted. Admins are limited to their organisation;
-- Super Admins may review across organisations. Instructors are deliberately
-- not accepted here until Draft 0004 creates the assignment scope.

CREATE FUNCTION private.review_student_registration(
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

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin') THEN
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

  IF v_actor_role = 'admin'
     AND (v_actor_org IS NULL OR v_actor_org <> v_registration.organisation_id) THEN
    RAISE EXCEPTION 'You may review registrations only in your organisation.'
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
        year FROM pg_catalog.timezone('Africa/Lagos', pg_catalog.now())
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

REVOKE ALL ON FUNCTION private.review_student_registration(uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.review_student_registration(uuid, text, text)
  TO authenticated, service_role;

COMMIT;

-- Review queue listing is intentionally not granted directly to Admins here.
-- A trusted endpoint will provide organisation-scoped queue data. Instructor
-- review authority will be added only after batch/course assignments exist.
