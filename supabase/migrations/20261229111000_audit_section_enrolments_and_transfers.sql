-- Record administrator enrolments and section transfers in the institutional audit log.
-- The existing RPC contract and reason-required transfer rule are preserved.

CREATE OR REPLACE FUNCTION private.enrol_student_in_batch(
  p_student_profile_id uuid,
  p_batch_id uuid,
  p_start_date date DEFAULT NULL::date,
  p_transfer_reason text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_batch public.training_batches%ROWTYPE;
  v_timezone text;
  v_effective_date date;
  v_student_org uuid;
  v_student_role text;
  v_student_approval_status text;
  v_student_is_active boolean;
  v_student_profile_org uuid;
  v_existing_id uuid;
  v_previous_batch_id uuid;
  v_previous_section_name text;
  v_new_id uuid;
  v_reason text := nullif(pg_catalog.btrim(p_transfer_reason), '');
  v_active_count integer;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT p.role, p.organisation_id
    INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin') OR v_actor_org IS NULL THEN
    RAISE EXCEPTION 'Only an active Admin or Super Admin can enrol or transfer students.'
      USING ERRCODE = '42501';
  END IF;

  SELECT b.* INTO v_batch
  FROM public.training_batches AS b
  WHERE b.id = p_batch_id
  FOR UPDATE;

  IF NOT FOUND OR v_batch.status <> 'active' THEN
    RAISE EXCEPTION 'An active destination section is required.' USING ERRCODE = 'P0002';
  END IF;

  IF v_actor_org IS DISTINCT FROM v_batch.organisation_id THEN
    RAISE EXCEPTION 'Admins can enrol students only in their organisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT o.timezone INTO v_timezone
  FROM public.organisations AS o WHERE o.id = v_batch.organisation_id;

  IF v_timezone IS NULL THEN
    RAISE EXCEPTION 'The institution timezone is not configured.' USING ERRCODE = '23514';
  END IF;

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

  SELECT p.role, p.approval_status, p.is_active, p.organisation_id
    INTO v_student_role, v_student_approval_status, v_student_is_active, v_student_profile_org
  FROM public.profiles AS p
  WHERE p.id = p_student_profile_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_student_role IS DISTINCT FROM 'student'
     OR v_student_approval_status IS DISTINCT FROM 'approved'
     OR v_student_is_active IS DISTINCT FROM true
     OR v_student_profile_org IS DISTINCT FROM v_batch.organisation_id THEN
    RAISE EXCEPTION 'Only active, approved student accounts in the destination organisation can be enrolled.'
      USING ERRCODE = '23514';
  END IF;

  SELECT e.id, e.batch_id, b.display_name
    INTO v_existing_id, v_previous_batch_id, v_previous_section_name
  FROM public.batch_enrolments AS e
  JOIN public.training_batches AS b
    ON b.id = e.batch_id AND b.organisation_id = e.organisation_id
  WHERE e.organisation_id = v_batch.organisation_id
    AND e.student_profile_id = p_student_profile_id
    AND e.course_id = v_batch.course_id
    AND e.status = 'active'
  FOR UPDATE OF e;

  IF v_existing_id IS NOT NULL AND v_previous_batch_id = p_batch_id THEN
    RETURN v_existing_id;
  END IF;

  IF v_existing_id IS NOT NULL AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A reason is required when transferring a student between sections.'
      USING ERRCODE = '22023';
  END IF;

  SELECT count(*)::integer INTO v_active_count
  FROM public.batch_enrolments AS e
  WHERE e.organisation_id = v_batch.organisation_id
    AND e.batch_id = p_batch_id
    AND e.status = 'active';

  IF v_batch.capacity IS NOT NULL AND v_active_count >= v_batch.capacity THEN
    RAISE EXCEPTION 'The destination section is full. Increase its capacity or choose another section.'
      USING ERRCODE = '55000';
  END IF;

  IF v_existing_id IS NOT NULL THEN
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

  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  VALUES (
    v_batch.organisation_id,
    v_actor_id,
    v_actor_role,
    CASE WHEN v_existing_id IS NULL THEN 'student.enrolled_in_section' ELSE 'student.section_transferred' END,
    'student_enrolment',
    v_new_id,
    'success',
    v_reason,
    jsonb_build_object(
      'student_profile_id', p_student_profile_id,
      'previous_enrolment_id', v_existing_id,
      'previous_section_id', v_previous_batch_id,
      'previous_section_name', v_previous_section_name,
      'new_enrolment_id', v_new_id,
      'destination_section_id', v_batch.id,
      'destination_section_name', v_batch.display_name,
      'transfer_reason', v_reason
    )
  );

  RETURN v_new_id;
END;
$function$;
