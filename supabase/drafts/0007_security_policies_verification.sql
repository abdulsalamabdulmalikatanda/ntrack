-- OnTels Academy — Draft 0007 read-only security verification
-- Run only after Drafts 0001–0007 have been applied to a disposable test database.
-- SELECT statements only; this file does not modify schema or data.

-- 1. Every expected application table exists and has RLS enabled.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'organisations','profiles','student_registrations','student_profiles',
    'student_registration_reviews','programmes','academic_periods','courses',
    'training_shifts','training_batches','student_registration_courses',
    'batch_instructors','batch_enrolments','batch_timetables','batch_sessions',
    'attendance_records','qr_tokens','attendance_audit_logs'
  )
ORDER BY c.relname;

-- 2. Authenticated receives SELECT only; anonymous receives no table privileges.
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon','authenticated')
ORDER BY table_name, grantee, privilege_type;

-- 3. Confirm the critical batch-enrolment and roster policies are present.
SELECT schemaname, tablename, policyname, cmd, roles, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles','student_profiles','training_batches',
    'batch_instructors','batch_enrolments','organisations'
  )
ORDER BY tablename, policyname;

-- 4. Confirm all policies on application tables.
SELECT tablename, policyname, cmd, roles, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 5. Confirm only explicitly approved private functions are executable by
-- authenticated users. Scheduler functions must remain unavailable.
SELECT p.oid::regprocedure AS function_signature,
       pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
       pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_can_execute
FROM pg_catalog.pg_proc AS p
JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'private'
ORDER BY p.proname, p.oid::regprocedure::text;

-- 6. Check that QR tokens have no authenticated SELECT policy and no browser
-- table privileges. Their raw bearer values are never stored in the table.
SELECT
  pg_catalog.has_table_privilege('anon', 'public.qr_tokens', 'SELECT') AS anon_can_read_qr_tokens,
  pg_catalog.has_table_privilege('authenticated', 'public.qr_tokens', 'SELECT') AS authenticated_can_read_qr_tokens,
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'qr_tokens'
  ) AS qr_tokens_has_policy;

-- 7. Check the append-only attendance audit trigger.
SELECT t.tgname, t.tgenabled, pg_catalog.pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_catalog.pg_trigger AS t
WHERE t.tgrelid = 'public.attendance_audit_logs'::regclass
  AND NOT t.tgisinternal
ORDER BY t.tgname;

-- 8. Confirm default privileges for future public objects.
SELECT defaclobjtype, defaclacl
FROM pg_catalog.pg_default_acl AS d
JOIN pg_catalog.pg_namespace AS n ON n.oid = d.defaclnamespace
WHERE n.nspname IN ('public','private')
ORDER BY n.nspname, d.defaclobjtype;

-- Expected:
-- * All 18 listed application tables exist and RLS is enabled.
-- * anon has no table privileges; authenticated has SELECT only.
-- * qr_tokens is unreadable by anon/authenticated and has no policy.
-- * scheduler functions are executable only by service_role.
-- * audit mutation trigger remains installed.
