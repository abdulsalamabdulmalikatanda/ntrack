-- Read-only verification for Migration 0005. Run in staging after applying.

SELECT
  (SELECT count(*) FROM public.batch_timetable) AS batch_timetable_rows,
  (SELECT count(*) FROM public.batch_sessions) AS generated_batch_sessions,
  (SELECT count(*) FROM public.timetable) AS legacy_timetable_rows,
  (SELECT count(*) FROM public.class_sessions) AS legacy_class_sessions;

SELECT jobid,jobname,schedule,command,username,active
FROM cron.job
WHERE jobname IN ('sync-today-sessions','ontells-sync-batch-sessions')
ORDER BY jobid;

SELECT status,count(*) AS session_count
FROM public.batch_sessions
GROUP BY status
ORDER BY status;

SELECT c.relname AS table_name,c.relrowsecurity AS rls_enabled,
       has_table_privilege('anon',c.oid,'SELECT') AS anon_select,
       has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
       has_table_privilege('service_role',c.oid,'SELECT') AS service_role_select
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('batch_timetable','batch_sessions')
ORDER BY c.relname;

-- Expected immediately after migration: zero batch timetable rows and zero batch
-- sessions until admins create active batches and schedules; legacy timetable and
-- class_sessions counts unchanged; both cron jobs active under postgres; new tables
-- have RLS enabled and no direct anon/authenticated SELECT grants.
