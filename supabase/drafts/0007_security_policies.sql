-- OnTels Academy — Security policy consolidation (Draft 0007)
-- TARGET: clean project knnyitasoeenacazwiqx, after Drafts 0001–0006.
-- REVIEW DRAFT ONLY. Do not apply to Supabase or the protected legacy N-Tels project.
-- This migration tightens existing read scopes and function/table privileges.
-- It does not grant browser-side table writes or change application data.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Fail closed if the preceding clean-project migrations are incomplete
-- ---------------------------------------------------------------------------

DO $preflight$
DECLARE
  v_name text;
BEGIN
  FOREACH v_name IN ARRAY ARRAY[
    'public.organisations',
    'public.profiles',
    'public.student_registrations',
    'public.student_profiles',
    'public.student_registration_reviews',
    'public.programmes',
    'public.academic_periods',
    'public.courses',
    'public.training_shifts',
    'public.training_batches',
    'public.student_registration_courses',
    'public.batch_instructors',
    'public.batch_enrolments',
    'public.batch_timetables',
    'public.batch_sessions',
    'public.attendance_records',
    'public.qr_tokens',
    'public.attendance_audit_logs'
  ]
  LOOP
    IF pg_catalog.to_regclass(v_name) IS NULL THEN
      RAISE EXCEPTION 'Draft 0007 preflight failed: required relation % is missing.', v_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF pg_catalog.to_regprocedure('private.current_organisation_id()') IS NULL
     OR pg_catalog.to_regprocedure('private.can_manage_batch_attendance(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Draft 0007 preflight failed: required authorisation helpers are missing.'
      USING ERRCODE = '55000';
  END IF;
END;
$preflight$;

-- ---------------------------------------------------------------------------
-- 2. Trusted, non-recursive profile visibility helpers
-- ---------------------------------------------------------------------------
-- These SECURITY DEFINER helpers read the underlying rows without causing
-- recursive profiles/batch RLS evaluation. They derive the actor from auth.uid()
-- and return only a boolean. They never accept caller-supplied roles or org IDs.

CREATE OR REPLACE FUNCTION private.is_active_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS actor
    WHERE actor.id = (SELECT auth.uid())
      AND actor.role = 'super_admin'
      AND actor.is_active = true
  );
$function$;

CREATE OR REPLACE FUNCTION private.can_view_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_target_role text;
  v_target_org uuid;
BEGIN
  IF v_actor_id IS NULL OR p_profile_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT p.role, p.organisation_id
    INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id
    AND p.is_active = true;

  IF v_actor_role IS NULL THEN
    RETURN false;
  END IF;

  IF v_actor_id = p_profile_id THEN
    RETURN true;
  END IF;

  SELECT p.role, p.organisation_id
    INTO v_target_role, v_target_org
  FROM public.profiles AS p
  WHERE p.id = p_profile_id
    AND p.is_active = true;

  IF v_target_role IS NULL THEN
    RETURN false;
  END IF;

  IF v_actor_role = 'super_admin' THEN
    RETURN true;
  END IF;

  IF v_actor_role = 'admin' THEN
    RETURN v_actor_org IS NOT NULL AND v_actor_org = v_target_org;
  END IF;

  IF v_actor_role = 'instructor'
     AND v_target_role = 'student'
     AND v_actor_org IS NOT NULL
     AND v_actor_org = v_target_org THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.batch_instructors AS bi
      JOIN public.batch_enrolments AS e
        ON e.organisation_id = bi.organisation_id
       AND e.batch_id = bi.batch_id
      JOIN public.organisations AS o
        ON o.id = bi.organisation_id
      WHERE bi.organisation_id = v_actor_org
        AND bi.instructor_profile_id = v_actor_id
        AND bi.status = 'active'
        AND bi.starts_on <= pg_catalog.timezone(o.timezone, pg_catalog.now())::date
        AND (bi.ends_on IS NULL OR bi.ends_on >= pg_catalog.timezone(o.timezone, pg_catalog.now())::date)
        AND e.student_profile_id = p_profile_id
        AND e.status = 'active'
        AND e.starts_on <= pg_catalog.timezone(o.timezone, pg_catalog.now())::date
        AND (e.ends_on IS NULL OR e.ends_on >= pg_catalog.timezone(o.timezone, pg_catalog.now())::date)
      LIMIT 1
    );
  END IF;

  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION private.is_active_super_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_view_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_active_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.can_view_profile(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Ensure every application table has RLS enabled
-- ---------------------------------------------------------------------------

ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_registration_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.programmes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_registration_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_timetables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_audit_logs ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 4. Replace over-broad or incomplete read policies
-- ---------------------------------------------------------------------------

-- Super Admin can see all organisations. Other users see only their own.
DROP POLICY IF EXISTS organisations_read_own ON public.organisations;
CREATE POLICY organisations_read_scoped
  ON public.organisations FOR SELECT TO authenticated
  USING (
    id = (SELECT private.current_organisation_id())
    OR (SELECT private.is_active_super_admin())
  );

-- Profile data: self, Admin within own organisation, Super Admin globally,
-- and Instructor only for students currently enrolled in an assigned batch.
DROP POLICY IF EXISTS profiles_read_self ON public.profiles;
CREATE POLICY profiles_read_scoped
  ON public.profiles FOR SELECT TO authenticated
  USING ((SELECT private.can_view_profile(id)));

DROP POLICY IF EXISTS student_profiles_read_self ON public.student_profiles;
CREATE POLICY student_profiles_read_scoped
  ON public.student_profiles FOR SELECT TO authenticated
  USING ((SELECT private.can_view_profile(profile_id)));

-- Catalogue access remains read-only, but Super Admin is not dependent on an
-- organisation_id being set on the platform-scoped account.
DROP POLICY IF EXISTS programmes_read_active_org ON public.programmes;
CREATE POLICY programmes_read_active_scoped
  ON public.programmes FOR SELECT TO authenticated
  USING (
    is_active = true
    AND (
      organisation_id = (SELECT private.current_organisation_id())
      OR (SELECT private.is_active_super_admin())
    )
  );

DROP POLICY IF EXISTS academic_periods_read_org ON public.academic_periods;
CREATE POLICY academic_periods_read_scoped
  ON public.academic_periods FOR SELECT TO authenticated
  USING (
    status IN ('planned', 'active')
    AND (
      organisation_id = (SELECT private.current_organisation_id())
      OR (SELECT private.is_active_super_admin())
    )
  );

DROP POLICY IF EXISTS courses_read_active_org ON public.courses;
CREATE POLICY courses_read_active_scoped
  ON public.courses FOR SELECT TO authenticated
  USING (
    is_active = true
    AND (
      organisation_id = (SELECT private.current_organisation_id())
      OR (SELECT private.is_active_super_admin())
    )
  );

DROP POLICY IF EXISTS training_shifts_read_active_org ON public.training_shifts;
CREATE POLICY training_shifts_read_active_scoped
  ON public.training_shifts FOR SELECT TO authenticated
  USING (
    is_active = true
    AND (
      organisation_id = (SELECT private.current_organisation_id())
      OR (SELECT private.is_active_super_admin())
    )
  );

-- Batch visibility is role-scoped. Staff see batches they are authorised to
-- manage; students see only batches in which they have an active enrolment.
DROP POLICY IF EXISTS training_batches_read_active_org ON public.training_batches;
CREATE POLICY training_batches_read_scoped
  ON public.training_batches FOR SELECT TO authenticated
  USING (
    private.can_manage_batch_attendance(organisation_id, id)
    OR EXISTS (
      SELECT 1
      FROM public.batch_enrolments AS e
      WHERE e.organisation_id = training_batches.organisation_id
        AND e.batch_id = training_batches.id
        AND e.student_profile_id = (SELECT auth.uid())
        AND e.status = 'active'
    )
  );

-- The previous policy exposed every organisation enrolment to every
-- authenticated user in that organisation. Replace it with a batch-scoped rule.
DROP POLICY IF EXISTS batch_enrolments_read_student_or_org ON public.batch_enrolments;
CREATE POLICY batch_enrolments_read_scoped
  ON public.batch_enrolments FOR SELECT TO authenticated
  USING (
    student_profile_id = (SELECT auth.uid())
    OR private.can_manage_batch_attendance(organisation_id, batch_id)
  );

-- An Instructor can see assignments only for batches they are assigned to;
-- Admin sees own organisation; Super Admin can see all.
DROP POLICY IF EXISTS batch_instructors_read_org ON public.batch_instructors;
CREATE POLICY batch_instructors_read_scoped
  ON public.batch_instructors FOR SELECT TO authenticated
  USING (
    private.can_manage_batch_attendance(organisation_id, batch_id)
  );

-- ---------------------------------------------------------------------------
-- 5. Lock down table, sequence and default privileges
-- ---------------------------------------------------------------------------
-- No authenticated browser role receives INSERT, UPDATE, DELETE, TRUNCATE,
-- REFERENCES or TRIGGER rights. All mutations use trusted RPCs/Edge Functions.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Restrict private-schema function execution
-- ---------------------------------------------------------------------------
-- Private functions are not exposed as public REST RPCs. Only the explicitly
-- listed authenticated operations/helpers can be invoked by signed-in users.
-- Trigger functions need no direct browser EXECUTE grant.

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO service_role;

GRANT USAGE ON SCHEMA private TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.current_organisation_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_active_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.can_view_profile(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.can_manage_batch_attendance(uuid, uuid) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.review_student_registration(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.assign_instructor_to_batch(uuid, uuid, text, date, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.enrol_student_in_batch(uuid, uuid, date, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.publish_batch_timetable(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.pause_batch_timetable(uuid, text) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.issue_student_qr_credential(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.issue_session_checkin_qr(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.revoke_student_qr_credential(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.student_check_in_with_session_qr(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.staff_check_in_student(uuid, uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.check_out_attendance(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.correct_attendance_status(uuid, uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.finalize_session_attendance(uuid) TO authenticated, service_role;

-- Scheduler-only functions remain service_role-only.
REVOKE ALL ON FUNCTION private.generate_batch_sessions(date, date, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.refresh_batch_session_states(timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.refresh_attendance_states(timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.generate_batch_sessions(date, date, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.refresh_batch_session_states(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION private.refresh_attendance_states(timestamptz) TO service_role;

COMMIT;

-- Review notes:
-- * QR token rows remain inaccessible to authenticated clients.
-- * Attendance and audit reads remain scoped by the Draft 0006 policies.
-- * No browser table writes are granted.
-- * The scheduler remains service_role-only and is not configured by this draft.
