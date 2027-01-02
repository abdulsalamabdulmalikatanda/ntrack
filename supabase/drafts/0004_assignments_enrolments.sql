-- OnTels Academy — Instructor assignments and student enrolments (Draft 0004)
-- TARGET: clean project knnyitasoeenacazwiqx, after Drafts 0001–0003.
-- REVIEW DRAFT ONLY. Do not apply to the protected legacy N-Tels project.
-- Trusted operations derive the actor from auth.uid(); no caller-supplied role,
-- organisation, or actor identifier is accepted.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Composite keys prevent cross-organisation relationships
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_org_id_id_unique UNIQUE (organisation_id, id);

ALTER TABLE public.student_profiles
  ADD CONSTRAINT student_profiles_org_profile_unique UNIQUE (organisation_id, profile_id);

-- ---------------------------------------------------------------------------
-- 2. Instructor-to-batch assignments
-- ---------------------------------------------------------------------------

CREATE TABLE public.batch_instructors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  instructor_profile_id uuid NOT NULL,
  assignment_role text NOT NULL DEFAULT 'lead'
    CHECK (assignment_role IN ('lead', 'assistant')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  starts_on date NOT NULL DEFAULT
    (pg_catalog.timezone('Africa/Lagos', pg_catalog.now())::date),
  ends_on date,
  assigned_by uuid NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_instructors_dates_valid CHECK (
    ends_on IS NULL OR ends_on >= starts_on
  ),
  CONSTRAINT batch_instructors_batch_same_org_fk
    FOREIGN KEY (organisation_id, batch_id)
    REFERENCES public.training_batches (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT batch_instructors_profile_same_org_fk
    FOREIGN KEY (organisation_id, instructor_profile_id)
    REFERENCES public.profiles (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT batch_instructors_assigner_fk
    FOREIGN KEY (assigned_by)
    REFERENCES public.profiles (id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX batch_instructors_one_active_lead_per_batch
  ON public.batch_instructors (organisation_id, batch_id)
  WHERE status = 'active' AND assignment_role = 'lead';

CREATE UNIQUE INDEX batch_instructors_unique_active_pair
  ON public.batch_instructors (organisation_id, batch_id, instructor_profile_id)
  WHERE status = 'active';

CREATE INDEX batch_instructors_instructor_lookup_idx
  ON public.batch_instructors (organisation_id, instructor_profile_id, status);

CREATE TRIGGER batch_instructors_set_updated_at
  BEFORE UPDATE ON public.batch_instructors
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- Validate the role of the assigned person; the composite FK already enforces
-- that the instructor belongs to this organisation.
CREATE FUNCTION private.validate_batch_instructor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_role text;
  v_batch_status text;
BEGIN
  SELECT p.role INTO v_role
  FROM public.profiles AS p
  WHERE p.id = NEW.instructor_profile_id
    AND p.organisation_id = NEW.organisation_id
    AND p.is_active = true;

  IF v_role IS DISTINCT FROM 'instructor'
     OR (NEW.status = 'active' AND NOT EXISTS (
       SELECT 1 FROM public.profiles AS p
       WHERE p.id = NEW.instructor_profile_id
         AND p.organisation_id = NEW.organisation_id
         AND p.is_active = true
     )) THEN
    RAISE EXCEPTION 'Only an active Instructor account can be assigned to a batch.'
      USING ERRCODE = '23514';
  END IF;

  SELECT b.status INTO v_batch_status
  FROM public.training_batches AS b
  WHERE b.id = NEW.batch_id
    AND b.organisation_id = NEW.organisation_id;

  IF v_batch_status NOT IN ('planned', 'active') THEN
    RAISE EXCEPTION 'Instructors can only be assigned to planned or active batches.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.validate_batch_instructor()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER batch_instructors_validate
  BEFORE INSERT OR UPDATE OF organisation_id, batch_id, instructor_profile_id, status
  ON public.batch_instructors
  FOR EACH ROW EXECUTE FUNCTION private.validate_batch_instructor();

-- ---------------------------------------------------------------------------
-- 3. Student-to-batch enrolment history
-- ---------------------------------------------------------------------------

CREATE TABLE public.batch_enrolments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  student_profile_id uuid NOT NULL,
  course_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'transferred', 'completed', 'withdrawn')),
  starts_on date NOT NULL DEFAULT
    (pg_catalog.timezone('Africa/Lagos', pg_catalog.now())::date),
  ends_on date,
  enrolled_by uuid NOT NULL,
  end_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_enrolments_dates_valid CHECK (
    ends_on IS NULL OR ends_on >= starts_on
  ),
  CONSTRAINT batch_enrolments_batch_same_org_fk
    FOREIGN KEY (organisation_id, batch_id)
    REFERENCES public.training_batches (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT batch_enrolments_student_same_org_fk
    FOREIGN KEY (organisation_id, student_profile_id)
    REFERENCES public.student_profiles (organisation_id, profile_id) ON DELETE RESTRICT,
  CONSTRAINT batch_enrolments_course_same_org_fk
    FOREIGN KEY (organisation_id, course_id)
    REFERENCES public.courses (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT batch_enrolments_enroller_fk
    FOREIGN KEY (enrolled_by)
    REFERENCES public.profiles (id) ON DELETE RESTRICT,
  CONSTRAINT batch_enrolments_end_reason_required CHECK (
    status = 'active' OR nullif(pg_catalog.btrim(end_reason), '') IS NOT NULL
  )
);

-- A student can be active in only one batch for a given course, but may take
-- different courses simultaneously. Transfer closes the prior row, never
-- overwrites or deletes it.
CREATE UNIQUE INDEX batch_enrolments_one_active_batch_per_course
  ON public.batch_enrolments (organisation_id, student_profile_id, course_id)
  WHERE status = 'active';

CREATE INDEX batch_enrolments_batch_roster_idx
  ON public.batch_enrolments (organisation_id, batch_id, status);

CREATE INDEX batch_enrolments_student_history_idx
  ON public.batch_enrolments (organisation_id, student_profile_id, starts_on DESC);

CREATE TRIGGER batch_enrolments_set_updated_at
  BEFORE UPDATE ON public.batch_enrolments
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE FUNCTION private.validate_batch_enrolment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_batch_course uuid;
  v_batch_status text;
  v_student_status text;
  v_approval_status text;
BEGIN
  SELECT b.course_id, b.status
    INTO v_batch_course, v_batch_status
  FROM public.training_batches AS b
  WHERE b.id = NEW.batch_id
    AND b.organisation_id = NEW.organisation_id;

  IF v_batch_course IS NULL OR v_batch_course <> NEW.course_id THEN
    RAISE EXCEPTION 'The selected batch does not belong to the enrolment course.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.status = 'active' AND v_batch_status <> 'active' THEN
    RAISE EXCEPTION 'New enrolments require an active batch.'
      USING ERRCODE = '23514';
  END IF;

  SELECT sp.status, p.approval_status
    INTO v_student_status, v_approval_status
  FROM public.student_profiles AS sp
  JOIN public.profiles AS p ON p.id = sp.profile_id
  WHERE sp.profile_id = NEW.student_profile_id
    AND sp.organisation_id = NEW.organisation_id
    AND p.is_active = true;

  IF v_student_status IS DISTINCT FROM 'active'
     OR v_approval_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'Only approved, active students can be enrolled.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.validate_batch_enrolment()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER batch_enrolments_validate
  BEFORE INSERT OR UPDATE OF organisation_id, batch_id, student_profile_id, course_id, status
  ON public.batch_enrolments
  FOR EACH ROW EXECUTE FUNCTION private.validate_batch_enrolment();

-- ---------------------------------------------------------------------------
-- 4. Trusted instructor assignment operation
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.assign_instructor_to_batch(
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

  INSERT INTO public.batch_instructors (
    organisation_id, batch_id, instructor_profile_id, assignment_role,
    starts_on, ends_on, assigned_by
  )
  VALUES (
    v_batch_org, p_batch_id, p_instructor_profile_id, p_assignment_role,
    COALESCE(p_starts_on, pg_catalog.timezone('Africa/Lagos', pg_catalog.now())::date),
    p_ends_on, v_actor_id
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Trusted enrolment and transfer operation
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.enrol_student_in_batch(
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
  v_student_org uuid;
  v_existing_id uuid;
  v_new_id uuid;
  v_effective_date date := COALESCE(
    p_start_date, pg_catalog.timezone('Africa/Lagos', pg_catalog.now())::date
  );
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

-- ---------------------------------------------------------------------------
-- 6. Instructor-scoped student registration review
-- ---------------------------------------------------------------------------
-- Extend the existing Draft 0002 operation. Instructors may approve/reject
-- only when the registration includes a course for which they currently have
-- an active assignment to a planned/active batch in their organisation.

ALTER TABLE public.student_registration_reviews
  DROP CONSTRAINT student_registration_reviews_actor_role_check;

ALTER TABLE public.student_registration_reviews
  ADD CONSTRAINT student_registration_reviews_actor_role_check
  CHECK (actor_role IN ('admin', 'super_admin', 'instructor'));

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
      AND bi.starts_on <= (pg_catalog.timezone('Africa/Lagos', pg_catalog.now())::date)
      AND (bi.ends_on IS NULL OR bi.ends_on >= (pg_catalog.timezone('Africa/Lagos', pg_catalog.now())::date))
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

-- ---------------------------------------------------------------------------
-- 7. RLS and browser read grants
-- ---------------------------------------------------------------------------

ALTER TABLE public.batch_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_enrolments ENABLE ROW LEVEL SECURITY;

CREATE POLICY batch_instructors_read_org
  ON public.batch_instructors FOR SELECT TO authenticated
  USING (
    organisation_id = (SELECT private.current_organisation_id())
    AND status = 'active'
  );

CREATE POLICY batch_enrolments_read_student_or_org
  ON public.batch_enrolments FOR SELECT TO authenticated
  USING (
    student_profile_id = (SELECT auth.uid())
    OR organisation_id = (SELECT private.current_organisation_id())
  );

REVOKE ALL ON TABLE public.batch_instructors, public.batch_enrolments
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.batch_instructors, public.batch_enrolments
  TO authenticated;
GRANT ALL ON TABLE public.batch_instructors, public.batch_enrolments
  TO service_role;

-- Keep the new SECURITY DEFINER operations private; authenticated users can
-- execute them, but all authorisation checks run inside the function.
REVOKE ALL ON FUNCTION private.assign_instructor_to_batch(uuid, uuid, text, date, date)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.enrol_student_in_batch(uuid, uuid, date, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.assign_instructor_to_batch(uuid, uuid, text, date, date)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.enrol_student_in_batch(uuid, uuid, date, text)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.review_student_registration(uuid, text, text)
  TO authenticated, service_role;

COMMIT;

-- No existing student is automatically enrolled and no existing instructor
-- is automatically assigned. Transfers preserve prior enrolment rows.
