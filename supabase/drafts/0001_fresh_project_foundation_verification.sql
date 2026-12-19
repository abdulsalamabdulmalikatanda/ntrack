-- OnTels Academy — Draft 0001 verification queries
-- READ ONLY. Run after Draft 0001 is applied to a disposable/staging project.
-- Every query should return the expected result described in the comments.

-- 1. Expected three foundation tables.
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('organisations', 'profiles', 'student_registrations')
ORDER BY table_name;

-- 2. Expected exactly one seeded organisation.
SELECT id, name, slug, timezone, is_active
FROM public.organisations
WHERE slug = 'ontels-academy';

-- 3. Expected RLS enabled on every public foundation table.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('organisations', 'profiles', 'student_registrations')
ORDER BY c.relname;

-- 4. Expected Auth trigger attached to auth.users.
SELECT trigger_name, event_object_schema, event_object_table, action_timing, event_manipulation
FROM information_schema.triggers
WHERE trigger_schema = 'auth'
  AND event_object_table = 'users'
  AND trigger_name = 'on_auth_user_created';

-- 5. Expected only self-read policies in this foundation.
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('organisations', 'profiles', 'student_registrations')
ORDER BY tablename, policyname;

-- 6. Expected browser clients have SELECT only and no direct writes.
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('organisations', 'profiles', 'student_registrations')
  AND grantee IN ('anon', 'authenticated')
ORDER BY table_name, grantee, privilege_type;

-- 7. Expected signup trigger function is not executable by API roles.
SELECT
  has_function_privilege('anon', 'private.handle_new_auth_user()', 'EXECUTE') AS anon_can_execute,
  has_function_privilege('authenticated', 'private.handle_new_auth_user()', 'EXECUTE') AS authenticated_can_execute,
  has_function_privilege('authenticated', 'private.current_organisation_id()', 'EXECUTE') AS authenticated_can_read_own_org_id;
