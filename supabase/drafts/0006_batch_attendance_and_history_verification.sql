-- Read-only verification for Migration 0006. Run in staging after applying.

SELECT
  (SELECT count(*) FROM public.batch_attendance) AS batch_attendance_rows,
  (SELECT count(*) FROM public.batch_attendance_audit_logs) AS batch_attendance_audit_rows,
  (SELECT count(*) FROM public.attendance) AS legacy_attendance_rows,
  (SELECT count(*) FROM public.attendance_audit_logs) AS legacy_attendance_audit_rows;

SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer,p.proconfig AS function_settings,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('record_batch_attendance','finalize_batch_absences','audit_batch_attendance_change')
ORDER BY p.proname;

SELECT jobid,jobname,schedule,command,username,active
FROM cron.job
WHERE jobname='ontells-finalize-batch-absences';

SELECT c.relname AS table_name,c.relrowsecurity AS rls_enabled,
       has_table_privilege('anon',c.oid,'SELECT') AS anon_select,
       has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
       has_table_privilege('service_role',c.oid,'SELECT') AS service_role_select
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('batch_attendance','batch_attendance_audit_logs')
ORDER BY c.relname;

-- Expected immediately after migration: zero new attendance and audit rows;
-- legacy attendance counts unchanged; attendance RPC executable only by service_role;
-- cron job active as postgres; RLS enabled and direct anon/authenticated access absent.
