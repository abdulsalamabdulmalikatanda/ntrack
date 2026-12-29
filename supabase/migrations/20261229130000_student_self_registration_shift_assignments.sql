CREATE OR REPLACE FUNCTION private.assign_student_shifts_after_registration()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_shift_ids uuid[];
  v_valid_count integer;
  v_timezone text;
  v_admission_date date;
  v_year smallint;
  v_sequence bigint;
  v_student_number text;
  v_registration_id uuid;
BEGIN
  IF NOT (NEW.raw_user_meta_data ? 'shift_ids') THEN
    RETURN NEW;
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles p
  WHERE p.id = NEW.id
  FOR UPDATE;

  IF NOT FOUND OR v_profile.role <> 'student' THEN
    RETURN NEW;
  END IF;

  IF v_profile.is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'This account cannot be activated for student registration.'
      USING ERRCODE = '55000';
  END IF;

  IF pg_catalog.jsonb_typeof(NEW.raw_user_meta_data -> 'shift_ids') <> 'array' THEN
    RAISE EXCEPTION 'Choose at least one valid shift.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(pg_catalog.array_agg(value::uuid ORDER BY ordinality), ARRAY[]::uuid[])
  INTO v_shift_ids
  FROM pg_catalog.jsonb_array_elements_text(NEW.raw_user_meta_data -> 'shift_ids')
    WITH ORDINALITY AS selected(value, ordinality);

  IF pg_catalog.cardinality(v_shift_ids) < 1
     OR pg_catalog.cardinality(v_shift_ids) > 3
     OR pg_catalog.cardinality(v_shift_ids) <> (
       SELECT pg_catalog.count(DISTINCT shift_id)::integer
       FROM pg_catalog.unnest(v_shift_ids) AS chosen(shift_id)
     ) THEN
    RAISE EXCEPTION 'Select one or more different active shifts.' USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_valid_count
  FROM public.training_shifts s
  WHERE s.id = ANY(v_shift_ids)
    AND s.organisation_id = v_profile.organisation_id
    AND s.is_active = true;

  IF v_valid_count <> pg_catalog.cardinality(v_shift_ids) THEN
    RAISE EXCEPTION 'One or more selected shifts are inactive or unavailable.' USING ERRCODE = '22023';
  END IF;

  SELECT o.timezone INTO v_timezone
  FROM public.organisations o
  WHERE o.id = v_profile.organisation_id AND o.is_active = true;

  IF v_timezone IS NULL THEN
    RAISE EXCEPTION 'The institution timezone is not configured.' USING ERRCODE = '23514';
  END IF;

  v_admission_date := pg_catalog.timezone(v_timezone, pg_catalog.now())::date;
  v_year := (EXTRACT(year FROM v_admission_date)::integer % 100)::smallint;

  INSERT INTO private.student_number_counters (admission_year, last_value)
  VALUES (v_year, 1)
  ON CONFLICT (admission_year)
  DO UPDATE SET last_value = private.student_number_counters.last_value + 1
  RETURNING last_value INTO v_sequence;

  v_student_number := 'ONT-' || pg_catalog.lpad(v_year::text, 2, '0') || '-' ||
    pg_catalog.lpad(v_sequence::text, 3, '0');

  INSERT INTO public.student_profiles (
    profile_id, organisation_id, student_number, admission_date, status
  )
  VALUES (
    NEW.id, v_profile.organisation_id, v_student_number, v_admission_date, 'active'
  )
  ON CONFLICT (profile_id) DO UPDATE
    SET organisation_id = EXCLUDED.organisation_id,
        status = 'active';

  UPDATE public.profiles
  SET approval_status = 'approved',
      approval_reviewed_by = NULL,
      approval_reviewed_at = NULL,
      approval_rejection_reason = NULL,
      updated_at = pg_catalog.now()
  WHERE id = NEW.id AND role = 'student' AND is_active = true;

  UPDATE public.student_registrations
  SET status = 'approved',
      programme_id = NULL,
      programme_name = NULL,
      selected_course_names = ARRAY[]::text[],
      section_id = NULL,
      submitted_at = pg_catalog.now(),
      reviewed_by = NULL,
      reviewed_at = NULL,
      rejection_reason = NULL,
      updated_at = pg_catalog.now()
  WHERE profile_id = NEW.id
    AND organisation_id = v_profile.organisation_id
  RETURNING id INTO v_registration_id;

  INSERT INTO public.student_shift_assignments (
    organisation_id, student_profile_id, shift_id, assigned_at, assigned_by, change_reason
  )
  SELECT v_profile.organisation_id, NEW.id, selected.shift_id, pg_catalog.now(), NULL,
         'Selected during student self-registration.'
  FROM pg_catalog.unnest(v_shift_ids) AS selected(shift_id)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  VALUES (
    v_profile.organisation_id, NEW.id, 'student',
    'student.self_registered_and_assigned_to_shifts',
    'student_shift_assignment', NEW.id, 'success', NULL,
    pg_catalog.jsonb_build_object(
      'student_profile_id', NEW.id,
      'student_number', v_student_number,
      'shift_ids', to_jsonb(v_shift_ids),
      'registration_id', v_registration_id
    )
  );

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.assign_student_shifts_after_registration() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zzz_assign_student_shifts_after_registration ON auth.users;
CREATE TRIGGER zzz_assign_student_shifts_after_registration
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION private.assign_student_shifts_after_registration();

CREATE OR REPLACE FUNCTION public.get_public_active_training_shifts()
RETURNS TABLE (id uuid, name text, sort_order integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT s.id, s.name, s.sort_order
  FROM public.training_shifts s
  JOIN public.organisations o ON o.id = s.organisation_id
  WHERE o.slug = 'ontels-academy'
    AND o.is_active = true
    AND s.is_active = true
  ORDER BY s.sort_order, s.name;
$function$;

REVOKE ALL ON FUNCTION public.get_public_active_training_shifts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_active_training_shifts() TO anon, authenticated;
