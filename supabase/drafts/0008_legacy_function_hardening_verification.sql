-- Read-only verification for Migration 0008. Run in staging after applying.

SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef,p.proconfig,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
AND p.proname IN (
  'generate_course_code','mark_absent_students','log_audit_action',
  'enforce_role_integrity','generate_student_number','calculate_session_cutoff',
  'auto_close_sessions','generate_daily_sessions','block_fake_absent',
  'check_single_open_session','current_organisation_id','current_user_role',
  'record_attendance','sync_today_sessions','handle_new_user'
)
ORDER BY p.proname;

SELECT jobid,jobname,schedule,command,username,active
FROM cron.job
ORDER BY jobid;

-- Expected:
-- - All ten advisor-flagged functions have a fixed pg_catalog,public search_path.
-- - No listed legacy function is executable by anon/authenticated/service_role.
-- - The existing sync_today_sessions cron job remains active and owned by postgres.
-- - No data or trigger definitions have changed.
