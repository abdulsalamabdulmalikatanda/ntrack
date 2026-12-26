-- Read-only verification for Migration 0004. Run in staging after applying.

SELECT
  (SELECT count(*) FROM public.batch_instructors) AS new_batch_instructor_assignments,
  (SELECT count(*) FROM public.batch_enrollments) AS new_batch_enrollments,
  (SELECT count(*) FROM public.enrollments) AS legacy_enrollments,
  (SELECT count(*) FROM public.teacher_class_assignments) AS legacy_teacher_assignments;

SELECT conrelid::regclass AS table_name,conname,pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid IN (
  'public.batch_instructors'::regclass,
  'public.batch_enrollments'::regclass
)
ORDER BY table_name,conname;

SELECT indexname,indexdef
FROM pg_indexes
WHERE schemaname='public'
  AND tablename IN ('batch_instructors','batch_enrollments')
ORDER BY tablename,indexname;

SELECT c.relname AS table_name,c.relrowsecurity AS rls_enabled,
       has_table_privilege('anon',c.oid,'SELECT') AS anon_select,
       has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
       has_table_privilege('service_role',c.oid,'SELECT') AS service_role_select
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'
  AND c.relname IN ('batch_instructors','batch_enrollments')
ORDER BY c.relname;

-- Expected immediately after migration: zero new batch instructor assignments
-- and zero new batch enrolments; legacy counts unchanged. Check constraints and
-- partial unique indexes exist; both new tables have RLS enabled and no direct
-- anon/authenticated SELECT grants.
