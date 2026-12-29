CREATE OR REPLACE FUNCTION public.complete_google_student_onboarding(
  p_full_name text,
  p_phone text,
  p_shift_ids uuid[]
)
RETURNS TABLE (student_number text, assigned_shift_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_timezone text;
  v_admission_date date;
  v_year smallint;
  v_sequence bigint;
  v_student_number text;
  v_valid_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in with Google before completing registration.' USING ERRCODE = '42501';
  END IF;
  SELECT p.* INTO v_profile FROM public.profiles p WHERE p.id = v_user_id FOR UPDATE;
  IF NOT FOUND OR v_profile.role <> 'student' OR v_profile.is_active IS DISTINCT FROM true OR v_profile.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'This account is not eligible for student onboarding.' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.length(pg_catalog.btrim(COALESCE(p_full_name, ''))) < 2 OR pg_catalog.length(pg_catalog.btrim(COALESCE(p_phone, ''))) < 7 THEN
    RAISE EXCEPTION 'Enter your full name and a valid phone number.' USING ERRCODE = '22023';
  END IF;
  IF p_shift_ids IS NULL OR pg_catalog.cardinality(p_shift_ids) < 1 OR pg_catalog.cardinality(p_shift_ids) > 3
     OR pg_catalog.cardinality(p_shift_ids) <> (SELECT pg_catalog.count(DISTINCT x)::integer FROM pg_catalog.unnest(p_shift_ids) AS t(x)) THEN
    RAISE EXCEPTION 'Select one or more different shifts.' USING ERRCODE = '22023';
  END IF;
  SELECT o.timezone INTO v_timezone FROM public.organisations o WHERE o.id = v_profile.organisation_id AND o.is_active = true;
  IF v_timezone IS NULL THEN
    RAISE EXCEPTION 'The institution is not currently available for registration.' USING ERRCODE = '23514';
  END IF;
  SELECT pg_catalog.count(*)::integer INTO v_valid_count FROM public.training_shifts s
  WHERE s.id = ANY(p_shift_ids) AND s.organisation_id = v_profile.organisation_id AND s.is_active = true;
  IF v_valid_count <> pg_catalog.cardinality(p_shift_ids) THEN
    RAISE EXCEPTION 'One or more shifts are no longer available. Refresh and try again.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.profiles SET full_name = pg_catalog.btrim(p_full_name), phone = pg_catalog.btrim(p_phone),
    approval_status = 'approved', approval_reviewed_by = NULL, approval_reviewed_at = NULL,
    approval_rejection_reason = NULL, updated_at = pg_catalog.now() WHERE id = v_user_id;
  SELECT sp.student_number INTO v_student_number FROM public.student_profiles sp WHERE sp.profile_id = v_user_id;
  IF v_student_number IS NULL THEN
    v_admission_date := pg_catalog.timezone(v_timezone, pg_catalog.now())::date;
    v_year := (EXTRACT(year FROM v_admission_date)::integer % 100)::smallint;
    INSERT INTO private.student_number_counters (admission_year, last_value) VALUES (v_year, 1)
    ON CONFLICT (admission_year) DO UPDATE SET last_value = private.student_number_counters.last_value + 1
    RETURNING last_value INTO v_sequence;
    v_student_number := 'ONT-' || pg_catalog.lpad(v_year::text, 2, '0') || '-' || pg_catalog.lpad(v_sequence::text, 3, '0');
    INSERT INTO public.student_profiles (profile_id, organisation_id, student_number, admission_date, status)
    VALUES (v_user_id, v_profile.organisation_id, v_student_number, v_admission_date, 'active');
  ELSE
    UPDATE public.student_profiles SET status = 'active', organisation_id = v_profile.organisation_id WHERE profile_id = v_user_id;
  END IF;
  INSERT INTO public.student_shift_assignments (organisation_id, student_profile_id, shift_id, assigned_at, assigned_by, change_reason)
  SELECT v_profile.organisation_id, v_user_id, x, pg_catalog.now(), NULL, 'Selected during Google student onboarding.'
  FROM pg_catalog.unnest(p_shift_ids) AS t(x) ON CONFLICT DO NOTHING;
  UPDATE public.student_registrations SET status = 'approved', programme_id = NULL, programme_name = NULL,
    selected_course_names = ARRAY[]::text[], section_id = NULL, submitted_at = pg_catalog.now(),
    reviewed_by = NULL, reviewed_at = NULL, rejection_reason = NULL, updated_at = pg_catalog.now()
  WHERE profile_id = v_user_id AND organisation_id = v_profile.organisation_id;
  INSERT INTO public.audit_logs (organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id, outcome, reason, metadata)
  VALUES (v_profile.organisation_id, v_user_id, 'student', 'student.google_onboarding_completed',
    'student_shift_assignment', v_user_id, 'success', NULL,
    pg_catalog.jsonb_build_object('student_number', v_student_number, 'shift_ids', to_jsonb(p_shift_ids), 'provider', 'google'));
  RETURN QUERY SELECT v_student_number, pg_catalog.cardinality(p_shift_ids);
END;
$function$;
REVOKE ALL ON FUNCTION public.complete_google_student_onboarding(text, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_google_student_onboarding(text, text, uuid[]) TO authenticated;
