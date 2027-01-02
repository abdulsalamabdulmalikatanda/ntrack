-- OnTels Academy — RPC permission hardening (Draft 0012)
-- Fix SQL NULL/three-valued-logic gaps in actor-role checks.
-- Apply after Drafts 0001–0011. This migration changes function bodies only.

BEGIN;

CREATE OR REPLACE FUNCTION private.enrol_student_in_batch(
  p_student_profile_id uuid,
  p_batch_id uuid,
  p_start_date date DEFAULT NULL,
  p_transfer_reason text DEFAULT NULL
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

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only an active Admin or Super Admin can enrol or transfer students.'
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

CREATE OR REPLACE FUNCTION private.issue_student_qr_credential(
  p_student_profile_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_student_org uuid;
  v_token text := pg_catalog.gen_random_uuid()::text;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT p.role, p.organisation_id INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'An active profile is required.' USING ERRCODE = '42501';
  END IF;

  SELECT sp.organisation_id INTO v_student_org
  FROM public.student_profiles AS sp
  JOIN public.profiles AS p ON p.id = sp.profile_id
  WHERE sp.profile_id = p_student_profile_id
    AND sp.status = 'active'
    AND p.role = 'student'
    AND p.is_active = true
    AND p.approval_status = 'approved';

  IF v_student_org IS NULL THEN
    RAISE EXCEPTION 'Active approved student not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    (v_actor_role = 'student' AND v_actor_id = p_student_profile_id)
    OR (v_actor_role = 'admin' AND v_actor_org = v_student_org)
    OR v_actor_role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'You cannot issue this student credential.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.qr_tokens
  SET revoked_at = pg_catalog.now()
  WHERE token_type = 'student_identity'
    AND student_profile_id = p_student_profile_id
    AND revoked_at IS NULL;

  INSERT INTO public.qr_tokens (
    organisation_id, token_hash, token_type, student_profile_id, issued_by
  )
  VALUES (
    v_student_org,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), 'hex'),
    'student_identity', p_student_profile_id, v_actor_id
  );

  RETURN v_token;
END;
$function$;

CREATE OR REPLACE FUNCTION private.revoke_student_qr_credential(
  p_student_profile_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_student_org uuid;
  v_count integer;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT p.role, p.organisation_id INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'An active profile is required.' USING ERRCODE = '42501';
  END IF;

  SELECT organisation_id INTO v_student_org
  FROM public.student_profiles WHERE profile_id = p_student_profile_id;

  IF v_student_org IS NULL OR NOT (
    (v_actor_role = 'student' AND v_actor_id = p_student_profile_id)
    OR (v_actor_role = 'admin' AND v_actor_org = v_student_org)
    OR v_actor_role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'You cannot revoke this student credential.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.qr_tokens
  SET revoked_at = pg_catalog.now()
  WHERE token_type = 'student_identity'
    AND student_profile_id = p_student_profile_id
    AND revoked_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION private.check_out_attendance(
  p_session_id uuid,
  p_student_profile_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_student_id uuid;
  v_record public.attendance_records%ROWTYPE;
  v_actor_role text;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT p.role INTO v_actor_role
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'An active profile is required.' USING ERRCODE = '42501';
  END IF;

  v_student_id := COALESCE(p_student_profile_id, v_actor_id);

  SELECT * INTO v_record
  FROM public.attendance_records
  WHERE session_id = p_session_id AND student_profile_id = v_student_id
  FOR UPDATE;

  IF NOT FOUND OR v_record.check_in_at IS NULL THEN
    RAISE EXCEPTION 'A checked-in attendance record was not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_record.check_out_at IS NOT NULL THEN
    RAISE EXCEPTION 'Checkout has already been recorded.' USING ERRCODE = '23505';
  END IF;
  IF v_record.finalized_at IS NOT NULL THEN
    RAISE EXCEPTION 'Finalized attendance cannot be changed.' USING ERRCODE = '55000';
  END IF;

  IF v_actor_id <> v_student_id AND NOT private.can_manage_batch_attendance(
    v_record.organisation_id, v_record.batch_id
  ) THEN
    RAISE EXCEPTION 'You are not authorised to check out this student.' USING ERRCODE = '42501';
  END IF;
  IF v_actor_id = v_student_id AND v_actor_role IS DISTINCT FROM 'student' THEN
    RAISE EXCEPTION 'Only the student can perform self-checkout.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.attendance_records
  SET check_out_at = pg_catalog.now(),
      check_out_method = CASE WHEN v_actor_id = v_student_id THEN 'student' ELSE 'staff' END,
      checked_out_by = v_actor_id
  WHERE id = v_record.id;

  INSERT INTO public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id,
    student_profile_id, actor_profile_id, actor_role, action, method
  )
  VALUES (
    v_record.organisation_id, v_record.id, v_record.session_id, v_record.batch_id,
    v_student_id, v_actor_id, v_actor_role, 'check_out',
    CASE WHEN v_actor_id = v_student_id THEN 'student' ELSE 'staff' END
  );

  RETURN v_record.id;
END;
$function$;

-- Reassert the intended private-function boundary after CREATE OR REPLACE.
REVOKE ALL ON FUNCTION private.enrol_student_in_batch(uuid, uuid, date, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.issue_student_qr_credential(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.revoke_student_qr_credential(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.check_out_attendance(uuid, uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.enrol_student_in_batch(uuid, uuid, date, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.issue_student_qr_credential(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.revoke_student_qr_credential(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.check_out_attendance(uuid, uuid) TO service_role;

COMMIT;
