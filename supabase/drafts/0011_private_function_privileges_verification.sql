-- Verification for Draft Migration 0011.
WITH expected(signature) AS (
  VALUES
    ('private.review_student_registration(uuid,text,text)'),
    ('private.assign_instructor_to_batch(uuid,uuid,text,date,date)'),
    ('private.enrol_student_in_batch(uuid,uuid,date,text)'),
    ('private.publish_batch_timetable(uuid)'),
    ('private.pause_batch_timetable(uuid,text)'),
    ('private.issue_student_qr_credential(uuid)'),
    ('private.issue_session_checkin_qr(uuid)'),
    ('private.revoke_student_qr_credential(uuid)'),
    ('private.student_check_in_with_session_qr(uuid,text)'),
    ('private.staff_check_in_student(uuid,uuid,text,text)'),
    ('private.check_out_attendance(uuid,uuid)'),
    ('private.correct_attendance_status(uuid,uuid,text,text)'),
    ('private.finalize_session_attendance(uuid)')
)
SELECT e.signature,
       pg_catalog.to_regprocedure(e.signature) IS NOT NULL AS exists,
       CASE WHEN pg_catalog.to_regprocedure(e.signature) IS NULL THEN false
            ELSE NOT pg_catalog.has_function_privilege(
              'authenticated', pg_catalog.to_regprocedure(e.signature), 'EXECUTE'
            ) END AS authenticated_cannot_execute,
       CASE WHEN pg_catalog.to_regprocedure(e.signature) IS NULL THEN false
            ELSE pg_catalog.has_function_privilege(
              'service_role', pg_catalog.to_regprocedure(e.signature), 'EXECUTE'
            ) END AS service_role_can_execute
FROM expected AS e
ORDER BY e.signature;
