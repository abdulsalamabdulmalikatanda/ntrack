-- Verification for Draft Migration 0009. Run after applying 0001-0009.
-- 1. Certificate batch/course relationship must be backed by a composite FK.
SELECT conname, pg_catalog.pg_get_constraintdef(oid) AS definition
FROM pg_catalog.pg_constraint
WHERE conrelid = 'public.certificates'::regclass
  AND conname = 'certificates_batch_course_match_fk';

-- 2. Every app-facing RPC must exist in public and be executable by authenticated.
WITH expected(signature) AS (
  VALUES
    ('public.review_student_registration(uuid,text,text)'),
    ('public.assign_instructor_to_batch(uuid,uuid,text,date,date)'),
    ('public.enrol_student_in_batch(uuid,uuid,date,text)'),
    ('public.publish_batch_timetable(uuid)'),
    ('public.pause_batch_timetable(uuid,text)'),
    ('public.issue_student_qr_credential(uuid)'),
    ('public.issue_session_checkin_qr(uuid)'),
    ('public.revoke_student_qr_credential(uuid)'),
    ('public.student_check_in_with_session_qr(uuid,text)'),
    ('public.staff_check_in_student(uuid,uuid,text,text)'),
    ('public.check_out_attendance(uuid,uuid)'),
    ('public.correct_attendance_status(uuid,uuid,text,text)'),
    ('public.finalize_session_attendance(uuid)')
)
SELECT e.signature,
       pg_catalog.to_regprocedure(e.signature) IS NOT NULL AS exists,
       CASE WHEN pg_catalog.to_regprocedure(e.signature) IS NULL THEN false
            ELSE pg_catalog.has_function_privilege(
              'authenticated', pg_catalog.to_regprocedure(e.signature), 'EXECUTE'
            ) END AS authenticated_can_execute,
       CASE WHEN pg_catalog.to_regprocedure(e.signature) IS NULL THEN false
            ELSE NOT pg_catalog.has_function_privilege(
              'anon', pg_catalog.to_regprocedure(e.signature), 'EXECUTE'
            ) END AS anon_cannot_execute
FROM expected AS e
ORDER BY e.signature;

-- 3. Private implementations remain present and private schema is not API exposed.
SELECT n.nspname,
       pg_catalog.position('private' IN coalesce(current_setting('pgrst.db_schemas', true), '')) > 0
         AS private_schema_appears_in_api_schema_config
FROM pg_catalog.pg_namespace AS n
WHERE n.nspname = 'private';
