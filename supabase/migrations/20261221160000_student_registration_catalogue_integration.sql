-- Student registration catalogue integration.
-- The public catalogue RPC exposes only active programme/course labels and IDs.
-- Signup metadata IDs are validated against the live organisation catalogue.
-- Registration course relationships and submission audit events are written atomically.
-- Approval now checks the canonical programme/course relationships.

BEGIN;

CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_organisation_id uuid;
  v_full_name text;
  v_phone text;
  v_programme text;
  v_programme_id uuid;
  v_course_ids uuid[];
  v_course_names text[];
  v_courses text[];
  v_registration_status text;
  v_registration_id uuid;
  v_invitation public.account_invitations%rowtype;
  v_course_count integer;
BEGIN
  SELECT o.id INTO v_organisation_id
  FROM public.organisations AS o
  WHERE o.slug = 'ontels-academy' AND o.is_active = true;

  IF v_organisation_id IS NULL THEN
    RAISE EXCEPTION 'OnTels Academy organisation configuration is missing.'
      USING errcode = '55000';
  END IF;

  SELECT ai.* INTO v_invitation
  FROM public.account_invitations AS ai
  WHERE ai.organisation_id = v_organisation_id
    AND ai.email = pg_catalog.lower(NEW.email)
    AND ai.status = 'pending'
    AND ai.expires_at > pg_catalog.now()
  ORDER BY ai.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    INSERT INTO public.profiles (
      id, organisation_id, role, full_name, email, phone, department,
      is_active, approval_status
    )
    VALUES (
      NEW.id, v_organisation_id, v_invitation.invited_role,
      COALESCE(
        v_invitation.invited_full_name,
        NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
        pg_catalog.split_part(NEW.email, '@', 1)
      ),
      pg_catalog.lower(NEW.email), v_invitation.invited_phone,
      v_invitation.department, true, 'approved'
    )
    ON CONFLICT (id) DO UPDATE
      SET organisation_id = excluded.organisation_id,
          role = excluded.role,
          full_name = excluded.full_name,
          email = excluded.email,
          phone = excluded.phone,
          department = excluded.department,
          is_active = true,
          approval_status = 'approved',
          updated_at = pg_catalog.now();
    RETURN NEW;
  END IF;

  v_full_name := COALESCE(
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    NULLIF(pg_catalog.split_part(NEW.email, '@', 1), '')
  );
  IF v_full_name IS NULL THEN v_full_name := 'New student'; END IF;
  v_phone := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone'), '');

  INSERT INTO public.profiles (
    id, organisation_id, role, full_name, email, phone,
    is_active, approval_status
  )
  VALUES (
    NEW.id, v_organisation_id, 'student', v_full_name,
    pg_catalog.lower(NEW.email), v_phone, true, 'review_required'
  )
  ON CONFLICT (id) DO NOTHING;

  IF NEW.raw_user_meta_data ? 'programme_id'
     OR NEW.raw_user_meta_data ? 'course_ids' THEN
    BEGIN
      v_programme_id := NULLIF(NEW.raw_user_meta_data ->> 'programme_id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'The selected programme is invalid.' USING errcode = '22023';
    END;

    IF v_programme_id IS NULL OR
       pg_catalog.jsonb_typeof(NEW.raw_user_meta_data -> 'course_ids') <> 'array' THEN
      RAISE EXCEPTION 'Choose a valid programme and at least one course.' USING errcode = '22023';
    END IF;

    SELECT p.name INTO v_programme
    FROM public.programmes p
    WHERE p.id = v_programme_id
      AND p.organisation_id = v_organisation_id
      AND p.is_active = true;

    IF v_programme IS NULL THEN
      RAISE EXCEPTION 'The selected programme is no longer available.' USING errcode = '22023';
    END IF;

    SELECT COALESCE(pg_catalog.array_agg(value::uuid ORDER BY ordinality), ARRAY[]::uuid[])
    INTO v_course_ids
    FROM pg_catalog.jsonb_array_elements_text(NEW.raw_user_meta_data -> 'course_ids')
      WITH ORDINALITY AS selected(value, ordinality);

    IF pg_catalog.cardinality(v_course_ids) < 1 OR pg_catalog.cardinality(v_course_ids) > 20
       OR pg_catalog.cardinality(v_course_ids) <> (
         SELECT pg_catalog.count(DISTINCT course_id)::integer
         FROM pg_catalog.unnest(v_course_ids) AS chosen(course_id)
       ) THEN
      RAISE EXCEPTION 'Select between 1 and 20 different courses.' USING errcode = '22023';
    END IF;

    SELECT
      pg_catalog.array_agg(c.title ORDER BY selected.ordinality),
      pg_catalog.count(*)::integer
    INTO v_course_names, v_course_count
    FROM pg_catalog.unnest(v_course_ids) WITH ORDINALITY AS selected(course_id, ordinality)
    JOIN public.courses c
      ON c.id = selected.course_id
     AND c.organisation_id = v_organisation_id
     AND c.programme_id = v_programme_id
     AND c.is_active = true;

    IF COALESCE(v_course_count, 0) <> pg_catalog.cardinality(v_course_ids) THEN
      RAISE EXCEPTION 'One or more selected courses are inactive or do not belong to this programme.' USING errcode = '22023';
    END IF;

    v_registration_status := CASE
      WHEN v_phone IS NOT NULL THEN 'pending'
      ELSE 'review_required'
    END;

    INSERT INTO public.student_registrations (
      profile_id, organisation_id, programme_id, programme_name,
      selected_course_names, status, submitted_at
    )
    VALUES (
      NEW.id, v_organisation_id, v_programme_id, v_programme,
      v_course_names, v_registration_status,
      CASE WHEN v_registration_status = 'pending' THEN pg_catalog.now() ELSE NULL END
    )
    RETURNING id INTO v_registration_id;

    INSERT INTO public.student_registration_courses (
      registration_id, organisation_id, course_id
    )
    SELECT v_registration_id, v_organisation_id, chosen.course_id
    FROM pg_catalog.unnest(v_course_ids) AS chosen(course_id);

    INSERT INTO public.audit_logs (
      organisation_id, actor_profile_id, actor_role, action,
      entity_type, entity_id, outcome, reason, metadata
    )
    VALUES (
      v_organisation_id, NEW.id, 'student', 'student.registration_submitted',
      'student_registration', v_registration_id, 'success', NULL,
      pg_catalog.jsonb_build_object(
        'programme_id', v_programme_id,
        'course_ids', to_jsonb(v_course_ids),
        'course_count', pg_catalog.cardinality(v_course_ids)
      )
    );
  ELSE
    -- Older sign-up clients and Google-first accounts cannot be treated as
    -- complete catalogue registrations; keep them out of the approval queue
    -- until their programme/course choices are reviewed.
    v_programme := NULLIF(pg_catalog.btrim(
      COALESCE(NEW.raw_user_meta_data ->> 'program', NEW.raw_user_meta_data ->> 'programme')
    ), '');
    SELECT COALESCE(
      pg_catalog.array_agg(pg_catalog.btrim(course_name)),
      ARRAY[]::text[]
    )
    INTO v_courses
    FROM pg_catalog.unnest(
      pg_catalog.regexp_split_to_array(COALESCE(NEW.raw_user_meta_data ->> 'course', ''), ',')
    ) AS course_name
    WHERE pg_catalog.btrim(course_name) <> '';

    INSERT INTO public.student_registrations (
      profile_id, organisation_id, programme_name, selected_course_names,
      status, submitted_at
    )
    VALUES (
      NEW.id, v_organisation_id, v_programme, v_courses,
      'review_required', NULL
    );
  END IF;

  RETURN NEW;
END;
$function$


CREATE OR REPLACE FUNCTION private.review_student_registration(p_registration_id uuid, p_decision text, p_reason text DEFAULT NULL::text)
 RETURNS TABLE(registration_id uuid, decision text, student_number text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decision must be approve or reject.' USING ERRCODE = '22023';
  END IF;

  v_reason := NULLIF(pg_catalog.btrim(p_reason), '');
  IF p_decision = 'reject' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A reason is required when rejecting a registration.' USING ERRCODE = '22023';
  END IF;

  SELECT p.role, p.organisation_id INTO v_actor_role, v_actor_org
  FROM public.profiles p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin', 'instructor') THEN
    RAISE EXCEPTION 'You are not authorised to review student registrations.' USING ERRCODE = '42501';
  END IF;

  SELECT r.* INTO v_registration
  FROM public.student_registrations r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_actor_role IN ('admin', 'instructor')
     AND (v_actor_org IS NULL OR v_actor_org <> v_registration.organisation_id) THEN
    RAISE EXCEPTION 'You may review registrations only in your organisation.' USING ERRCODE = '42501';
  END IF;

  SELECT o.timezone INTO v_organisation_timezone
  FROM public.organisations o WHERE o.id = v_registration.organisation_id;

  IF v_organisation_timezone IS NULL THEN
    RAISE EXCEPTION 'The organisation timezone is not configured.' USING ERRCODE = '23514';
  END IF;

  IF v_actor_role = 'instructor' AND NOT EXISTS (
    SELECT 1
    FROM public.student_registration_courses src
    JOIN public.training_batches b
      ON b.organisation_id = src.organisation_id AND b.course_id = src.course_id
    JOIN public.batch_instructors bi
      ON bi.organisation_id = b.organisation_id AND bi.batch_id = b.id
    WHERE src.registration_id = v_registration.id
      AND bi.instructor_profile_id = v_actor_id
      AND bi.status = 'active'
      AND bi.starts_on <= pg_catalog.timezone(v_organisation_timezone, pg_catalog.now())::date
      AND (bi.ends_on IS NULL OR bi.ends_on >= pg_catalog.timezone(v_organisation_timezone, pg_catalog.now())::date)
      AND b.status IN ('planned', 'active')
  ) THEN
    RAISE EXCEPTION 'You may review only students selecting courses in batches assigned to you.' USING ERRCODE = '42501';
  END IF;

  IF v_registration.status NOT IN ('pending', 'review_required') THEN
    RAISE EXCEPTION 'Only pending or review-required registrations can be reviewed.' USING ERRCODE = '55000';
  END IF;

  SELECT p.* INTO v_student
  FROM public.profiles p
  WHERE p.id = v_registration.profile_id AND p.role = 'student'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The registration does not belong to a student profile.' USING ERRCODE = '23514';
  END IF;

  IF p_decision = 'approve' THEN
    IF v_student.phone IS NULL
       OR NULLIF(pg_catalog.btrim(v_registration.programme_name), '') IS NULL
       OR pg_catalog.cardinality(v_registration.selected_course_names) = 0 THEN
      RAISE EXCEPTION 'Complete phone, programme and at least one course before approval.' USING ERRCODE = '23514';
    END IF;

    IF v_registration.programme_id IS NOT NULL AND (
      NOT EXISTS (
        SELECT 1 FROM public.programmes p
        WHERE p.id = v_registration.programme_id
          AND p.organisation_id = v_registration.organisation_id
      )
      OR NOT EXISTS (
        SELECT 1 FROM public.student_registration_courses src
        WHERE src.registration_id = v_registration.id
          AND src.organisation_id = v_registration.organisation_id
      )
    ) THEN
      RAISE EXCEPTION 'The selected programme or course relationships are incomplete.' USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.student_profiles sp
      WHERE sp.profile_id = v_registration.profile_id
    ) THEN
      RAISE EXCEPTION 'A student identity already exists for this registration.' USING ERRCODE = '23505';
    END IF;

    v_admission_date := pg_catalog.timezone(v_organisation_timezone, pg_catalog.now())::date;
    v_year := (EXTRACT(year FROM pg_catalog.timezone(v_organisation_timezone, pg_catalog.now()))::integer % 100)::smallint;

    INSERT INTO private.student_number_counters (admission_year, last_value)
    VALUES (v_year, 1)
    ON CONFLICT (admission_year)
    DO UPDATE SET last_value = private.student_number_counters.last_value + 1
    RETURNING last_value INTO v_sequence;

    v_student_number := 'ONT-' || pg_catalog.lpad(v_year::text, 2, '0') || '-' || pg_catalog.lpad(v_sequence::text, 3, '0');

    INSERT INTO public.student_profiles (profile_id, organisation_id, student_number, admission_date)
    VALUES (v_registration.profile_id, v_registration.organisation_id, v_student_number, v_admission_date);

    UPDATE public.student_registrations
    SET status = 'approved', reviewed_by = v_actor_id, reviewed_at = pg_catalog.now(), rejection_reason = NULL
    WHERE id = v_registration.id;

    UPDATE public.profiles
    SET approval_status = 'approved', approval_reviewed_by = v_actor_id,
        approval_reviewed_at = pg_catalog.now(), approval_rejection_reason = NULL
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
    SET status = 'rejected', reviewed_by = v_actor_id,
        reviewed_at = pg_catalog.now(), rejection_reason = v_reason
    WHERE id = v_registration.id;

    UPDATE public.profiles
    SET approval_status = 'rejected', approval_reviewed_by = v_actor_id,
        approval_reviewed_at = pg_catalog.now(), approval_rejection_reason = v_reason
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
$function$


CREATE OR REPLACE FUNCTION public.get_public_student_registration_catalogue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'programmes',
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code) ORDER BY p.name)
      FROM public.programmes p
      WHERE p.organisation_id = o.id AND p.is_active = true
    ), '[]'::jsonb),
    'courses',
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'programme_id', c.programme_id, 'title', c.title, 'code', c.code) ORDER BY c.title)
      FROM public.courses c
      JOIN public.programmes p ON p.id = c.programme_id AND p.organisation_id = c.organisation_id
      WHERE c.organisation_id = o.id AND c.is_active = true AND p.is_active = true
    ), '[]'::jsonb)
  )
  FROM public.organisations o
  WHERE o.slug = 'ontels-academy' AND o.is_active = true
  LIMIT 1;
$function$


REVOKE ALL ON FUNCTION public.get_public_student_registration_catalogue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_student_registration_catalogue() TO anon, authenticated;

COMMIT;
