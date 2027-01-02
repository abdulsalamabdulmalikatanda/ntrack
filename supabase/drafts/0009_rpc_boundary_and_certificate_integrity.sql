-- Migration 0009: public RPC boundary and certificate batch/course integrity
-- Draft only. Apply only after the complete migration set has passed staging tests.
BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Ensure a certificate's course is the course delivered by its batch.
-- The referenced triple is unique because organisation + batch ID is unique.
-- ---------------------------------------------------------------------------
ALTER TABLE public.training_batches
  ADD CONSTRAINT training_batches_org_id_course_unique
  UNIQUE (organisation_id, id, course_id);

ALTER TABLE public.certificates
  ADD CONSTRAINT certificates_batch_course_match_fk
  FOREIGN KEY (organisation_id, batch_id, course_id)
  REFERENCES public.training_batches (organisation_id, id, course_id)
  ON DELETE RESTRICT;

-- ---------------------------------------------------------------------------
-- 2. Expose a narrow PostgREST RPC surface in public.
-- Underlying SECURITY DEFINER functions remain in private. Each operation
-- derives the actor from auth.uid() inside the private implementation.
-- These wrappers do not accept an actor ID or role from the client.
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.review_student_registration(
  p_registration_id uuid, p_decision text, p_reason text DEFAULT NULL
)
RETURNS TABLE (registration_id uuid, decision text, student_number text)
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT * FROM private.review_student_registration(p_registration_id, p_decision, p_reason);
$fn$;

CREATE FUNCTION public.assign_instructor_to_batch(
  p_batch_id uuid, p_instructor_profile_id uuid,
  p_assignment_role text DEFAULT 'lead',
  p_starts_on date DEFAULT NULL, p_ends_on date DEFAULT NULL
)
RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.assign_instructor_to_batch(
    p_batch_id, p_instructor_profile_id, p_assignment_role, p_starts_on, p_ends_on
  );
$fn$;

CREATE FUNCTION public.enrol_student_in_batch(
  p_student_profile_id uuid, p_batch_id uuid,
  p_start_date date DEFAULT NULL, p_transfer_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.enrol_student_in_batch(
    p_student_profile_id, p_batch_id, p_start_date, p_transfer_reason
  );
$fn$;

CREATE FUNCTION public.publish_batch_timetable(p_timetable_id uuid)
RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.publish_batch_timetable(p_timetable_id);
$fn$;

CREATE FUNCTION public.pause_batch_timetable(p_timetable_id uuid, p_reason text)
RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.pause_batch_timetable(p_timetable_id, p_reason);
$fn$;

CREATE FUNCTION public.issue_student_qr_credential(p_student_profile_id uuid)
RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.issue_student_qr_credential(p_student_profile_id);
$fn$;

CREATE FUNCTION public.issue_session_checkin_qr(p_session_id uuid)
RETURNS TABLE (token text, expires_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT * FROM private.issue_session_checkin_qr(p_session_id);
$fn$;

CREATE FUNCTION public.revoke_student_qr_credential(p_student_profile_id uuid)
RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.revoke_student_qr_credential(p_student_profile_id);
$fn$;

CREATE FUNCTION public.student_check_in_with_session_qr(p_session_id uuid, p_raw_token text)
RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.student_check_in_with_session_qr(p_session_id, p_raw_token);
$fn$;

CREATE FUNCTION public.staff_check_in_student(
  p_session_id uuid, p_student_profile_id uuid,
  p_method text DEFAULT 'manual', p_student_qr_token text DEFAULT NULL
)
RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.staff_check_in_student(
    p_session_id, p_student_profile_id, p_method, p_student_qr_token
  );
$fn$;

CREATE FUNCTION public.check_out_attendance(
  p_session_id uuid, p_student_profile_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.check_out_attendance(p_session_id, p_student_profile_id);
$fn$;

CREATE FUNCTION public.correct_attendance_status(
  p_session_id uuid, p_student_profile_id uuid, p_new_status text, p_reason text
)
RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.correct_attendance_status(
    p_session_id, p_student_profile_id, p_new_status, p_reason
  );
$fn$;

CREATE FUNCTION public.finalize_session_attendance(p_session_id uuid)
RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT private.finalize_session_attendance(p_session_id);
$fn$;

-- Revoke default PUBLIC/anon execution and grant only the signed-in role.
REVOKE ALL ON FUNCTION public.review_student_registration(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.assign_instructor_to_batch(uuid, uuid, text, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enrol_student_in_batch(uuid, uuid, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.publish_batch_timetable(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pause_batch_timetable(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_student_qr_credential(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_session_checkin_qr(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_student_qr_credential(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.student_check_in_with_session_qr(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_check_in_student(uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_out_attendance(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.correct_attendance_status(uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_session_attendance(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.review_student_registration(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assign_instructor_to_batch(uuid, uuid, text, date, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enrol_student_in_batch(uuid, uuid, date, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.publish_batch_timetable(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pause_batch_timetable(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.issue_student_qr_credential(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.issue_session_checkin_qr(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revoke_student_qr_credential(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.student_check_in_with_session_qr(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.staff_check_in_student(uuid, uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.check_out_attendance(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.correct_attendance_status(uuid, uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.finalize_session_attendance(uuid) TO authenticated, service_role;

COMMIT;
