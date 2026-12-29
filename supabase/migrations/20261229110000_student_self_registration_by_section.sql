-- Automatic student registration into an active, capacity-checked section.
-- Existing section, timetable, attendance, staff invitation and legacy review flows remain intact.

ALTER TABLE public.student_registrations
  ADD COLUMN section_id uuid;

ALTER TABLE public.student_registrations
  ADD CONSTRAINT student_registrations_section_same_org_fk
  FOREIGN KEY (organisation_id, section_id)
  REFERENCES public.training_batches (organisation_id, id)
  ON DELETE RESTRICT;

CREATE INDEX student_registrations_section_id_idx
  ON public.student_registrations (section_id)
  WHERE section_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_public_student_registration_catalogue()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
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
    ), '[]'::jsonb),
    'sections',
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', b.id,
          'batch_code', b.batch_code,
          'display_name', b.display_name,
          'shift_name', s.name,
          'capacity', b.capacity,
          'enrolled_count', counts.enrolled_count,
          'remaining_slots', CASE WHEN b.capacity IS NULL THEN NULL ELSE GREATEST(b.capacity - counts.enrolled_count, 0) END,
          'is_full', CASE WHEN b.capacity IS NULL THEN false ELSE counts.enrolled_count >= b.capacity END
        )
        ORDER BY s.sort_order NULLS LAST, b.display_name
      )
      FROM public.training_batches b
      LEFT JOIN public.training_shifts s
        ON s.id = b.shift_id
       AND s.organisation_id = b.organisation_id
       AND s.is_active = true
      CROSS JOIN LATERAL (
        SELECT count(*)::integer AS enrolled_count
        FROM public.batch_enrolments e
        WHERE e.organisation_id = b.organisation_id
          AND e.batch_id = b.id
          AND e.status = 'active'
      ) counts
      WHERE b.organisation_id = o.id
        AND b.status = 'active'
    ), '[]'::jsonb)
  )
  FROM public.organisations o
  WHERE o.slug = 'ontels-academy' AND o.is_active = true
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.get_public_student_registration_catalogue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_student_registration_catalogue() TO anon, authenticated;

CREATE OR REPLACE FUNCTION private.auto_enrol_student_from_auth_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_batch public.training_batches%ROWTYPE;
  v_section_id uuid;
  v_timezone text;
  v_admission_date date;
  v_year smallint;
  v_sequence bigint;
  v_student_number text;
  v_enrolled_count integer;
BEGIN
  IF NOT (NEW.raw_user_meta_data ? 'section_id') THEN
    RETURN NEW;
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles p
  WHERE p.id = NEW.id
  FOR UPDATE;

  -- Staff invitations are processed by the existing auth trigger and must never
  -- be converted into student accounts by public registration metadata.
  IF NOT FOUND OR v_profile.role <> 'student' THEN
    RETURN NEW;
  END IF;

  IF v_profile.is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'This account cannot be activated for student registration.'
      USING ERRCODE = '55000';
  END IF;

  BEGIN
    v_section_id := NULLIF(NEW.raw_user_meta_data ->> 'section_id', '')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Choose a valid section.' USING ERRCODE = '22023';
  END;

  IF v_section_id IS NULL THEN
    RAISE EXCEPTION 'Choose a section before creating your student account.'
      USING ERRCODE = '22023';
  END IF;

  SELECT b.* INTO v_batch
  FROM public.training_batches b
  WHERE b.id = v_section_id
  FOR UPDATE;

  IF NOT FOUND OR v_batch.status <> 'active' THEN
    RAISE EXCEPTION 'This section is no longer open for registration. Please choose another section.'
      USING ERRCODE = '55000';
  END IF;

  IF v_batch.organisation_id IS DISTINCT FROM v_profile.organisation_id THEN
    RAISE EXCEPTION 'The selected section does not belong to this institution.'
      USING ERRCODE = '42501';
  END IF;

  IF v_batch.shift_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.training_shifts s
    WHERE s.id = v_batch.shift_id
      AND s.organisation_id = v_batch.organisation_id
      AND s.is_active = true
  ) THEN
    RAISE EXCEPTION 'This section is temporarily unavailable. Please choose another section.'
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*)::integer INTO v_enrolled_count
  FROM public.batch_enrolments e
  WHERE e.organisation_id = v_batch.organisation_id
    AND e.batch_id = v_batch.id
    AND e.status = 'active';

  IF v_batch.capacity IS NOT NULL AND v_enrolled_count >= v_batch.capacity THEN
    RAISE EXCEPTION 'This section has just become full. Please choose another section.'
      USING ERRCODE = '55000';
  END IF;

  SELECT o.timezone INTO v_timezone
  FROM public.organisations o
  WHERE o.id = v_batch.organisation_id;

  IF v_timezone IS NULL THEN
    RAISE EXCEPTION 'The institution timezone is not configured.'
      USING ERRCODE = '23514';
  END IF;

  v_admission_date := pg_catalog.timezone(v_timezone, pg_catalog.now())::date;
  v_year := (EXTRACT(year FROM v_admission_date)::integer % 100)::smallint;

  INSERT INTO private.student_number_counters (admission_year, last_value)
  VALUES (v_year, 1)
  ON CONFLICT (admission_year)
  DO UPDATE SET last_value = private.student_number_counters.last_value + 1
  RETURNING last_value INTO v_sequence;

  v_student_number := 'ONT-' || pg_catalog.lpad(v_year::text, 2, '0') || '-' || pg_catalog.lpad(v_sequence::text, 3, '0');

  INSERT INTO public.student_profiles (
    profile_id, organisation_id, student_number, admission_date, status
  )
  VALUES (
    NEW.id, v_batch.organisation_id, v_student_number, v_admission_date, 'active'
  );

  UPDATE public.profiles
  SET approval_status = 'approved',
      approval_reviewed_by = NULL,
      approval_reviewed_at = NULL,
      approval_rejection_reason = NULL,
      updated_at = pg_catalog.now()
  WHERE id = NEW.id AND role = 'student' AND is_active = true;

  UPDATE public.student_registrations
  SET status = 'approved',
      section_id = v_batch.id,
      submitted_at = pg_catalog.now(),
      reviewed_by = NULL,
      reviewed_at = NULL,
      rejection_reason = NULL,
      updated_at = pg_catalog.now()
  WHERE profile_id = NEW.id
    AND organisation_id = v_batch.organisation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student registration could not be linked to the selected section.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.batch_enrolments (
    organisation_id, batch_id, student_profile_id, course_id,
    status, starts_on, enrolled_by
  )
  VALUES (
    v_batch.organisation_id,
    v_batch.id,
    NEW.id,
    v_batch.course_id,
    'active',
    COALESCE(v_batch.starts_on, v_admission_date),
    NEW.id
  );

  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  VALUES (
    v_batch.organisation_id, NEW.id, 'student',
    'student.self_registered_and_enrolled',
    'training_batch', v_batch.id, 'success', NULL,
    jsonb_build_object(
      'student_profile_id', NEW.id,
      'student_number', v_student_number,
      'section_id', v_batch.id,
      'section_name', v_batch.display_name
    )
  );

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.auto_enrol_student_from_auth_metadata() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_auto_enrol_student_into_selected_section ON auth.users;
CREATE TRIGGER zz_auto_enrol_student_into_selected_section
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION private.auto_enrol_student_from_auth_metadata();
