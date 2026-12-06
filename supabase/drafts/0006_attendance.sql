-- OnTels Academy — Attendance engine (Draft 0006)
-- TARGET: clean project knnyitasoeenacazwiqx, after Drafts 0001–0005.
-- REVIEW DRAFT ONLY. Do not apply to Supabase or the protected legacy N-Tels project.
-- QR credentials contain opaque UUID bearer values only; only SHA-256 hashes are stored.
-- All attendance writes are performed by trusted SECURITY DEFINER functions.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Attendance records and QR credential registry
-- ---------------------------------------------------------------------------

ALTER TABLE public.student_profiles
  ADD CONSTRAINT student_profiles_org_profile_unique UNIQUE (organisation_id, profile_id);

ALTER TABLE public.batch_sessions
  ADD CONSTRAINT batch_sessions_org_id_batch_unique UNIQUE (organisation_id, id, batch_id),
  ADD CONSTRAINT batch_sessions_org_id_unique UNIQUE (organisation_id, id);

CREATE TABLE public.attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  student_profile_id uuid NOT NULL,
  attendance_status text NOT NULL DEFAULT 'present'
    CHECK (attendance_status IN ('present', 'late', 'absent', 'excused')),
  check_in_at timestamptz,
  check_in_method text
    CHECK (check_in_method IN ('student_qr', 'student_id_qr', 'manual')),
  checked_in_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  check_out_at timestamptz,
  check_out_method text
    CHECK (check_out_method IN ('student', 'staff', 'automatic')),
  checked_out_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  correction_reason text,
  corrected_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  corrected_at timestamptz,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_records_session_batch_same_org_fk
    FOREIGN KEY (organisation_id, session_id, batch_id)
    REFERENCES public.batch_sessions (organisation_id, id, batch_id) ON DELETE RESTRICT,
  CONSTRAINT attendance_records_batch_same_org_fk
    FOREIGN KEY (organisation_id, batch_id)
    REFERENCES public.training_batches (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT attendance_records_student_same_org_fk
    FOREIGN KEY (organisation_id, student_profile_id)
    REFERENCES public.student_profiles (organisation_id, profile_id) ON DELETE RESTRICT,
  CONSTRAINT attendance_records_session_student_unique
    UNIQUE (session_id, student_profile_id),
  CONSTRAINT attendance_records_checkin_consistent CHECK (
    (check_in_at IS NULL AND check_in_method IS NULL AND checked_in_by IS NULL)
    OR (check_in_at IS NOT NULL AND check_in_method IS NOT NULL)
  ),
  CONSTRAINT attendance_records_checkout_after_checkin CHECK (
    check_out_at IS NULL OR (check_in_at IS NOT NULL AND check_out_at >= check_in_at)
  ),
  CONSTRAINT attendance_records_correction_consistent CHECK (
    (corrected_at IS NULL AND corrected_by IS NULL AND correction_reason IS NULL)
    OR (
      corrected_at IS NOT NULL AND corrected_by IS NOT NULL
      AND nullif(pg_catalog.btrim(correction_reason), '') IS NOT NULL
    )
  )
);

CREATE INDEX attendance_records_org_session_idx
  ON public.attendance_records (organisation_id, session_id, attendance_status);
CREATE INDEX attendance_records_student_history_idx
  ON public.attendance_records (organisation_id, student_profile_id, created_at DESC);

CREATE TRIGGER attendance_records_set_updated_at
  BEFORE UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TABLE public.qr_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  token_hash text NOT NULL UNIQUE
    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  token_type text NOT NULL
    CHECK (token_type IN ('student_identity', 'session_checkin')),
  student_profile_id uuid,
  session_id uuid,
  issued_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT qr_tokens_student_same_org_fk
    FOREIGN KEY (organisation_id, student_profile_id)
    REFERENCES public.student_profiles (organisation_id, profile_id) ON DELETE RESTRICT,
  CONSTRAINT qr_tokens_session_same_org_fk
    FOREIGN KEY (organisation_id, session_id)
    REFERENCES public.batch_sessions (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT qr_tokens_subject_consistent CHECK (
    (token_type = 'student_identity' AND student_profile_id IS NOT NULL AND session_id IS NULL)
    OR
    (token_type = 'session_checkin' AND session_id IS NOT NULL AND student_profile_id IS NULL
      AND expires_at IS NOT NULL)
  )
);

CREATE INDEX qr_tokens_active_student_idx
  ON public.qr_tokens (organisation_id, student_profile_id)
  WHERE token_type = 'student_identity' AND revoked_at IS NULL;
CREATE INDEX qr_tokens_active_session_idx
  ON public.qr_tokens (organisation_id, session_id, expires_at)
  WHERE token_type = 'session_checkin' AND revoked_at IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Append-only attendance audit
-- ---------------------------------------------------------------------------

CREATE TABLE public.attendance_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  attendance_record_id uuid,
  session_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  student_profile_id uuid NOT NULL,
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL
    CHECK (actor_role IN ('super_admin', 'admin', 'instructor', 'student', 'system')),
  action text NOT NULL
    CHECK (action IN (
      'check_in', 'check_out', 'manual_mark', 'status_corrected',
      'auto_checkout', 'marked_absent', 'finalized', 'qr_issued', 'qr_revoked'
    )),
  method text,
  reason text,
  previous_status text,
  new_status text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_audit_record_same_org_fk
    FOREIGN KEY (attendance_record_id)
    REFERENCES public.attendance_records(id) ON DELETE RESTRICT,
  CONSTRAINT attendance_audit_session_same_org_fk
    FOREIGN KEY (organisation_id, session_id, batch_id)
    REFERENCES public.batch_sessions (organisation_id, id, batch_id) ON DELETE RESTRICT,
  CONSTRAINT attendance_audit_student_same_org_fk
    FOREIGN KEY (organisation_id, student_profile_id)
    REFERENCES public.student_profiles (organisation_id, profile_id) ON DELETE RESTRICT
);

CREATE INDEX attendance_audit_session_idx
  ON public.attendance_audit_logs (organisation_id, session_id, created_at DESC);
CREATE INDEX attendance_audit_student_idx
  ON public.attendance_audit_logs (organisation_id, student_profile_id, created_at DESC);

CREATE FUNCTION private.reject_attendance_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Attendance audit history is append-only.'
    USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION private.reject_attendance_audit_mutation()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER attendance_audit_no_update
  BEFORE UPDATE OR DELETE ON public.attendance_audit_logs
  FOR EACH ROW EXECUTE FUNCTION private.reject_attendance_audit_mutation();

-- ---------------------------------------------------------------------------
-- 3. Shared authorisation helpers
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.can_manage_batch_attendance(
  p_organisation_id uuid,
  p_batch_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = (SELECT auth.uid())
      AND p.is_active = true
      AND (
        p.role = 'super_admin'
        OR (p.role = 'admin' AND p.organisation_id = p_organisation_id)
        OR (
          p.role = 'instructor'
          AND p.organisation_id = p_organisation_id
          AND EXISTS (
            SELECT 1
            FROM public.batch_instructors AS bi
            WHERE bi.organisation_id = p_organisation_id
              AND bi.batch_id = p_batch_id
              AND bi.instructor_profile_id = p.id
              AND bi.status = 'active'
              AND bi.starts_on <= pg_catalog.timezone(
                (SELECT o.timezone FROM public.organisations AS o
                 WHERE o.id = p_organisation_id), pg_catalog.now()
              )::date
              AND (bi.ends_on IS NULL OR bi.ends_on >= pg_catalog.timezone(
                (SELECT o.timezone FROM public.organisations AS o
                 WHERE o.id = p_organisation_id), pg_catalog.now()
              )::date)
          )
        )
      )
  );
$function$;

REVOKE ALL ON FUNCTION private.can_manage_batch_attendance(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_manage_batch_attendance(uuid, uuid)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. QR credential issuance and revocation
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.issue_student_qr_credential(p_student_profile_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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

CREATE FUNCTION private.issue_session_checkin_qr(p_session_id uuid)
RETURNS TABLE (token text, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_session public.batch_sessions%ROWTYPE;
  v_token text := pg_catalog.gen_random_uuid()::text;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT s.* INTO v_session
  FROM public.batch_sessions AS s
  WHERE s.id = p_session_id
  FOR UPDATE;

  IF NOT FOUND OR v_session.status <> 'open' THEN
    RAISE EXCEPTION 'A session QR can be issued only while the session is open.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT private.can_manage_batch_attendance(
    v_session.organisation_id, v_session.batch_id
  ) THEN
    RAISE EXCEPTION 'You are not assigned to manage this session.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.qr_tokens
  SET revoked_at = pg_catalog.now()
  WHERE token_type = 'session_checkin'
    AND session_id = p_session_id
    AND revoked_at IS NULL;

  INSERT INTO public.qr_tokens (
    organisation_id, token_hash, token_type, session_id, issued_by, expires_at
  )
  VALUES (
    v_session.organisation_id,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), 'hex'),
    'session_checkin', p_session_id, v_actor_id,
    LEAST(v_session.closeout_due_at, v_session.ends_at)
  );

  RETURN QUERY SELECT v_token, LEAST(v_session.closeout_due_at, v_session.ends_at);
END;
$function$;

CREATE FUNCTION private.revoke_student_qr_credential(p_student_profile_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_student_org uuid;
  v_count integer;
BEGIN
  SELECT p.role, p.organisation_id INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  SELECT organisation_id INTO v_student_org
  FROM public.student_profiles WHERE profile_id = p_student_profile_id;

  IF v_actor_id IS NULL OR v_student_org IS NULL
     OR NOT (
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

-- ---------------------------------------------------------------------------
-- 5. Student self check-in using a session QR
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.student_check_in_with_session_qr(
  p_session_id uuid,
  p_raw_token text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_session public.batch_sessions%ROWTYPE;
  v_token_ok boolean;
  v_record_id uuid;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF p_raw_token IS NULL OR length(p_raw_token) > 64 THEN
    RAISE EXCEPTION 'Invalid session QR.' USING ERRCODE = '22023';
  END IF;

  SELECT s.* INTO v_session
  FROM public.batch_sessions AS s
  WHERE s.id = p_session_id;

  IF NOT FOUND OR v_session.status <> 'open'
     OR pg_catalog.now() < v_session.starts_at
     OR pg_catalog.now() >= v_session.ends_at THEN
    RAISE EXCEPTION 'This class session is not accepting check-ins.'
      USING ERRCODE = '55000';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.qr_tokens AS q
    WHERE q.token_type = 'session_checkin'
      AND q.session_id = p_session_id
      AND q.organisation_id = v_session.organisation_id
      AND q.token_hash = pg_catalog.encode(
        pg_catalog.sha256(pg_catalog.convert_to(p_raw_token, 'UTF8')), 'hex'
      )
      AND q.revoked_at IS NULL
      AND q.expires_at > pg_catalog.now()
  ) INTO v_token_ok;

  IF NOT v_token_ok THEN
    RAISE EXCEPTION 'This session QR is invalid or expired.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    JOIN public.student_profiles AS sp ON sp.profile_id = p.id
    JOIN public.batch_enrolments AS e
      ON e.organisation_id = sp.organisation_id
     AND e.student_profile_id = sp.profile_id
    WHERE p.id = v_actor_id
      AND p.role = 'student'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND sp.status = 'active'
      AND e.organisation_id = v_session.organisation_id
      AND e.batch_id = v_session.batch_id
      AND e.status = 'active'
      AND e.starts_on <= v_session.session_date
      AND (e.ends_on IS NULL OR e.ends_on >= v_session.session_date)
  ) THEN
    RAISE EXCEPTION 'You are not actively enrolled in this class.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.attendance_records (
    organisation_id, session_id, batch_id, student_profile_id,
    attendance_status, check_in_at, check_in_method, checked_in_by
  )
  VALUES (
    v_session.organisation_id, v_session.id, v_session.batch_id, v_actor_id,
    'present', pg_catalog.now(), 'student_qr', v_actor_id
  )
  ON CONFLICT (session_id, student_profile_id) DO NOTHING
  RETURNING id INTO v_record_id;

  IF v_record_id IS NULL THEN
    RAISE EXCEPTION 'Attendance has already been recorded for this session.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id,
    student_profile_id, actor_profile_id, actor_role, action, method, new_status
  )
  VALUES (
    v_session.organisation_id, v_record_id, v_session.id, v_session.batch_id,
    v_actor_id, v_actor_id, 'student', 'check_in', 'student_qr', 'present'
  );

  RETURN v_record_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Staff QR scan and manual attendance
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.staff_check_in_student(
  p_session_id uuid,
  p_student_profile_id uuid,
  p_method text DEFAULT 'manual',
  p_student_qr_token text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_session public.batch_sessions%ROWTYPE;
  v_record_id uuid;
  v_actor_role text;
  v_token_ok boolean := false;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF p_method NOT IN ('manual', 'student_id_qr') THEN
    RAISE EXCEPTION 'Use manual or student_id_qr for staff attendance.'
      USING ERRCODE = '22023';
  END IF;

  SELECT s.* INTO v_session
  FROM public.batch_sessions AS s
  WHERE s.id = p_session_id;

  IF NOT FOUND OR v_session.status <> 'open'
     OR pg_catalog.now() < v_session.starts_at
     OR pg_catalog.now() >= v_session.ends_at THEN
    RAISE EXCEPTION 'This session is not accepting attendance marks.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT private.can_manage_batch_attendance(
    v_session.organisation_id, v_session.batch_id
  ) THEN
    RAISE EXCEPTION 'You are not authorised to mark this class.'
      USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_actor_role
  FROM public.profiles WHERE id = v_actor_id AND is_active = true;

  IF p_method = 'student_id_qr' THEN
    IF p_student_qr_token IS NULL OR length(p_student_qr_token) > 64 THEN
      RAISE EXCEPTION 'A valid student QR credential is required.'
        USING ERRCODE = '22023';
    END IF;
    SELECT EXISTS (
      SELECT 1 FROM public.qr_tokens AS q
      WHERE q.token_type = 'student_identity'
        AND q.student_profile_id = p_student_profile_id
        AND q.organisation_id = v_session.organisation_id
        AND q.token_hash = pg_catalog.encode(
          pg_catalog.sha256(pg_catalog.convert_to(p_student_qr_token, 'UTF8')), 'hex'
        )
        AND q.revoked_at IS NULL
    ) INTO v_token_ok;
    IF NOT v_token_ok THEN
      RAISE EXCEPTION 'Student QR credential is invalid or revoked.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.student_profiles AS sp
    JOIN public.profiles AS p ON p.id = sp.profile_id
    JOIN public.batch_enrolments AS e
      ON e.organisation_id = sp.organisation_id
     AND e.student_profile_id = sp.profile_id
    WHERE sp.profile_id = p_student_profile_id
      AND sp.organisation_id = v_session.organisation_id
      AND sp.status = 'active'
      AND p.role = 'student'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND e.batch_id = v_session.batch_id
      AND e.status = 'active'
      AND e.starts_on <= v_session.session_date
      AND (e.ends_on IS NULL OR e.ends_on >= v_session.session_date)
  ) THEN
    RAISE EXCEPTION 'Student is not actively enrolled in this class.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.attendance_records (
    organisation_id, session_id, batch_id, student_profile_id,
    attendance_status, check_in_at, check_in_method, checked_in_by
  )
  VALUES (
    v_session.organisation_id, v_session.id, v_session.batch_id, p_student_profile_id,
    'present', pg_catalog.now(), p_method, v_actor_id
  )
  ON CONFLICT (session_id, student_profile_id) DO NOTHING
  RETURNING id INTO v_record_id;

  IF v_record_id IS NULL THEN
    RAISE EXCEPTION 'Attendance has already been recorded for this session.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id,
    student_profile_id, actor_profile_id, actor_role, action, method, new_status
  )
  VALUES (
    v_session.organisation_id, v_record_id, v_session.id, v_session.batch_id,
    p_student_profile_id, v_actor_id, v_actor_role, CASE WHEN p_method = 'manual' THEN 'manual_mark' ELSE 'check_in' END, p_method, 'present'
  );

  RETURN v_record_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. Optional checkout and staff-only corrections
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.check_out_attendance(
  p_session_id uuid,
  p_student_profile_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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

  SELECT role INTO v_actor_role
  FROM public.profiles WHERE id = v_actor_id AND is_active = true;

  IF v_actor_id <> v_student_id AND NOT private.can_manage_batch_attendance(
    v_record.organisation_id, v_record.batch_id
  ) THEN
    RAISE EXCEPTION 'You are not authorised to check out this student.'
      USING ERRCODE = '42501';
  END IF;
  IF v_actor_id = v_student_id AND v_actor_role <> 'student' THEN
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

CREATE FUNCTION private.correct_attendance_status(
  p_session_id uuid,
  p_student_profile_id uuid,
  p_new_status text,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_record public.attendance_records%ROWTYPE;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF p_new_status NOT IN ('present', 'late', 'absent', 'excused') OR v_reason IS NULL THEN
    RAISE EXCEPTION 'Choose a valid status and provide a correction reason.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_record
  FROM public.attendance_records
  WHERE session_id = p_session_id AND student_profile_id = p_student_profile_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance record not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT private.can_manage_batch_attendance(
    v_record.organisation_id, v_record.batch_id
  ) THEN
    RAISE EXCEPTION 'Only the assigned Instructor, organisation Admin or Super Admin can correct attendance.'
      USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_actor_role
  FROM public.profiles WHERE id = v_actor_id AND is_active = true;
  IF v_record.finalized_at IS NOT NULL AND v_actor_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only Super Admin can override finalized attendance.' USING ERRCODE = '55000';
  END IF;

  UPDATE public.attendance_records
  SET attendance_status = p_new_status,
      correction_reason = v_reason,
      corrected_by = v_actor_id,
      corrected_at = pg_catalog.now()
  WHERE id = v_record.id;

  INSERT INTO public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id,
    student_profile_id, actor_profile_id, actor_role, action, reason,
    previous_status, new_status
  )
  VALUES (
    v_record.organisation_id, v_record.id, v_record.session_id, v_record.batch_id,
    v_record.student_profile_id, v_actor_id, v_actor_role, 'status_corrected',
    v_reason, v_record.attendance_status, p_new_status
  );

  RETURN v_record.id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 8. Finalisation and automatic close-out
-- ---------------------------------------------------------------------------

ALTER TABLE public.batch_sessions
  ADD COLUMN attendance_finalized_at timestamptz,
  ADD COLUMN attendance_finalized_by uuid
    REFERENCES public.profiles(id) ON DELETE RESTRICT;

CREATE FUNCTION private.finalize_session_attendance(p_session_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_session public.batch_sessions%ROWTYPE;
  v_count integer := 0;
  v_row record;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_session
  FROM public.batch_sessions
  WHERE id = p_session_id
  FOR UPDATE;
  IF NOT FOUND OR v_session.status NOT IN ('closed', 'finalized') THEN
    RAISE EXCEPTION 'Only a closed session can be finalised.' USING ERRCODE = '55000';
  END IF;
  IF NOT private.can_manage_batch_attendance(
    v_session.organisation_id, v_session.batch_id
  ) THEN
    RAISE EXCEPTION 'You are not authorised to finalise this session.'
      USING ERRCODE = '42501';
  END IF;
  IF v_session.attendance_finalized_at IS NOT NULL THEN
    RAISE EXCEPTION 'Attendance has already been finalised.' USING ERRCODE = '23505';
  END IF;

  SELECT role INTO v_actor_role
  FROM public.profiles WHERE id = v_actor_id AND is_active = true;

  -- Create explicit absent rows for every active enrolment without a check-in.
  INSERT INTO public.attendance_records (
    organisation_id, session_id, batch_id, student_profile_id, attendance_status
  )
  SELECT v_session.organisation_id, v_session.id, v_session.batch_id,
         e.student_profile_id, 'absent'
  FROM public.batch_enrolments AS e
  WHERE e.organisation_id = v_session.organisation_id
    AND e.batch_id = v_session.batch_id
    AND e.status = 'active'
    AND e.starts_on <= v_session.session_date
    AND (e.ends_on IS NULL OR e.ends_on >= v_session.session_date)
  ON CONFLICT (session_id, student_profile_id) DO NOTHING;

  UPDATE public.attendance_records
  SET finalized_at = pg_catalog.now()
  WHERE session_id = v_session.id AND finalized_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.batch_sessions
  SET attendance_finalized_at = pg_catalog.now(),
      attendance_finalized_by = v_actor_id
  WHERE id = v_session.id;

  FOR v_row IN
    SELECT ar.id, ar.student_profile_id, ar.attendance_status
    FROM public.attendance_records AS ar
    WHERE ar.session_id = v_session.id
  LOOP
    INSERT INTO public.attendance_audit_logs (
      organisation_id, attendance_record_id, session_id, batch_id,
      student_profile_id, actor_profile_id, actor_role, action, new_status
    )
    VALUES (
      v_session.organisation_id, v_row.id, v_session.id, v_session.batch_id,
      v_row.student_profile_id, v_actor_id, v_actor_role, 'finalized',
      v_row.attendance_status
    );
  END LOOP;

  RETURN v_count;
END;
$function$;

CREATE FUNCTION private.refresh_attendance_states(p_at timestamptz DEFAULT pg_catalog.now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session record;
  v_total integer := 0;
  v_count integer;
BEGIN
  IF p_at IS NULL THEN
    RAISE EXCEPTION 'A valid timestamp is required.' USING ERRCODE = '22023';
  END IF;

  -- Scheduler-only automation. Checkout and finalise once the timetable
  -- session reaches its close-out deadline. Audit actor is explicitly system.
  FOR v_session IN
    SELECT s.*
    FROM public.batch_sessions AS s
    WHERE s.status = 'finalized'
      AND s.attendance_finalized_at IS NULL
      AND s.closeout_due_at <= p_at
    FOR UPDATE
  LOOP
    INSERT INTO public.attendance_audit_logs (
      organisation_id, attendance_record_id, session_id, batch_id,
      student_profile_id, actor_profile_id, actor_role, action, method
    )
    SELECT ar.organisation_id, ar.id, ar.session_id, ar.batch_id,
           ar.student_profile_id, NULL, 'system', 'auto_checkout', 'automatic'
    FROM public.attendance_records AS ar
    WHERE ar.session_id = v_session.id
      AND ar.check_in_at IS NOT NULL
      AND ar.check_out_at IS NULL;

    UPDATE public.attendance_records
    SET check_out_at = COALESCE(check_out_at, v_session.ends_at),
        check_out_method = 'automatic',
        checked_out_by = NULL
    WHERE session_id = v_session.id
      AND check_in_at IS NOT NULL
      AND check_out_at IS NULL;

    INSERT INTO public.attendance_records (
      organisation_id, session_id, batch_id, student_profile_id, attendance_status
    )
    SELECT v_session.organisation_id, v_session.id, v_session.batch_id,
           e.student_profile_id, 'absent'
    FROM public.batch_enrolments AS e
    WHERE e.organisation_id = v_session.organisation_id
      AND e.batch_id = v_session.batch_id
      AND e.status = 'active'
      AND e.starts_on <= v_session.session_date
      AND (e.ends_on IS NULL OR e.ends_on >= v_session.session_date)
    ON CONFLICT (session_id, student_profile_id) DO NOTHING;

    UPDATE public.attendance_records
    SET finalized_at = p_at
    WHERE session_id = v_session.id AND finalized_at IS NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_total := v_total + v_count;

    UPDATE public.batch_sessions
    SET attendance_finalized_at = p_at,
        attendance_finalized_by = NULL
    WHERE id = v_session.id;

    INSERT INTO public.attendance_audit_logs (
      organisation_id, attendance_record_id, session_id, batch_id,
      student_profile_id, actor_profile_id, actor_role, action, method, new_status
    )
    SELECT ar.organisation_id, ar.id, ar.session_id, ar.batch_id,
           ar.student_profile_id, NULL, 'system',
           CASE WHEN ar.attendance_status = 'absent' THEN 'marked_absent'
                ELSE 'finalized' END,
           CASE WHEN ar.check_out_method = 'automatic' THEN 'automatic' ELSE NULL END,
           ar.attendance_status
    FROM public.attendance_records AS ar
    WHERE ar.session_id = v_session.id;
  END LOOP;

  RETURN v_total;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 9. RLS, read scopes and trusted write permissions
-- ---------------------------------------------------------------------------

ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY attendance_records_read_scoped
  ON public.attendance_records FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
        AND (
          (p.role = 'super_admin')
          OR (p.role = 'admin' AND p.organisation_id = attendance_records.organisation_id)
          OR (
            p.role = 'instructor'
            AND private.can_manage_batch_attendance(
              attendance_records.organisation_id, attendance_records.batch_id
            )
          )
          OR (p.role = 'student' AND p.id = attendance_records.student_profile_id)
        )
    )
  );

CREATE POLICY attendance_audit_read_scoped
  ON public.attendance_audit_logs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
        AND (
          p.role = 'super_admin'
          OR (p.role = 'admin' AND p.organisation_id = attendance_audit_logs.organisation_id)
          OR (
            p.role = 'instructor'
            AND private.can_manage_batch_attendance(
              attendance_audit_logs.organisation_id, attendance_audit_logs.batch_id
            )
          )
          OR (p.role = 'student' AND p.id = attendance_audit_logs.student_profile_id)
        )
    )
  );

-- Raw QR tokens are never readable from the database API.
REVOKE ALL ON TABLE public.attendance_records, public.qr_tokens,
  public.attendance_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendance_records, public.attendance_audit_logs
  TO authenticated;
GRANT ALL ON TABLE public.attendance_records, public.qr_tokens,
  public.attendance_audit_logs TO service_role;

-- RPCs are the only browser write path. No student correction-request workflow
-- is created. Corrections require an assigned Instructor, Admin or Super Admin.
REVOKE ALL ON FUNCTION private.issue_student_qr_credential(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.issue_session_checkin_qr(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.revoke_student_qr_credential(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.student_check_in_with_session_qr(uuid, text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.staff_check_in_student(uuid, uuid, text, text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.check_out_attendance(uuid, uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.correct_attendance_status(uuid, uuid, text, text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.finalize_session_attendance(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.refresh_attendance_states(timestamptz)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.issue_student_qr_credential(uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.issue_session_checkin_qr(uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.revoke_student_qr_credential(uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.student_check_in_with_session_qr(uuid, text)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.staff_check_in_student(uuid, uuid, text, text)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.check_out_attendance(uuid, uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.correct_attendance_status(uuid, uuid, text, text)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.finalize_session_attendance(uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.refresh_attendance_states(timestamptz)
  TO service_role;

COMMIT;

-- Scheduler integration:
-- 1) Run private.refresh_batch_session_states(now()) from Draft 0005.
-- 2) Then run private.refresh_attendance_states(now()).
-- Run both at least once per minute with the service_role credential held only
-- by a trusted server-side scheduler. Never expose it in browser code.
-- Session QR tokens expire at session end; rotate/reissue to revoke old QR values.
-- Student identity QR tokens remain revocable and must be rotated if exposed.
