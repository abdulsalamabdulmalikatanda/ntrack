-- Migration 0011: keep privileged private implementations server-only.
-- Public RPC wrappers from Migration 0009 are the authenticated API boundary.
BEGIN;

REVOKE EXECUTE ON FUNCTION private.review_student_registration(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.assign_instructor_to_batch(uuid, uuid, text, date, date) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.enrol_student_in_batch(uuid, uuid, date, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.publish_batch_timetable(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.pause_batch_timetable(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.issue_student_qr_credential(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.issue_session_checkin_qr(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.revoke_student_qr_credential(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.student_check_in_with_session_qr(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.staff_check_in_student(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.check_out_attendance(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.correct_attendance_status(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.finalize_session_attendance(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.review_student_registration(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.assign_instructor_to_batch(uuid, uuid, text, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION private.enrol_student_in_batch(uuid, uuid, date, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.publish_batch_timetable(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.pause_batch_timetable(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.issue_student_qr_credential(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.issue_session_checkin_qr(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.revoke_student_qr_credential(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.student_check_in_with_session_qr(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.staff_check_in_student(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.check_out_attendance(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.correct_attendance_status(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.finalize_session_attendance(uuid) TO service_role;

COMMIT;
