-- OnTels Academy — Draft 0002 read-only verification
-- Run only after Drafts 0001 and 0002 have been deliberately applied to staging.

-- 1. Confirm the new tables, columns and constraints exist.
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'student_profiles',
    'student_registration_reviews',
    'student_registrations',
    'profiles'
  )
ORDER BY table_name;

-- 2. Confirm private counter table exists and is not exposed through public.
SELECT table_schema, table_name
FROM information_schema.tables
WHERE (table_schema, table_name) IN (
  ('private', 'student_number_counters'),
  ('public', 'student_number_counters')
);

-- 3. Confirm RLS is enabled on all Draft 0002 public tables.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('student_profiles', 'student_registration_reviews')
ORDER BY c.relname;

-- 4. Confirm the trusted review function exists only in private schema.
SELECT n.nspname AS function_schema, p.proname AS function_name,
       pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_catalog.pg_proc AS p
JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'private'
  AND p.proname = 'review_student_registration';

-- 5. Confirm browser roles cannot write student identity or review history.
SELECT
  has_table_privilege('authenticated', 'public.student_profiles', 'INSERT') AS authenticated_can_insert_student_profile,
  has_table_privilege('authenticated', 'public.student_profiles', 'UPDATE') AS authenticated_can_update_student_profile,
  has_table_privilege('authenticated', 'public.student_registration_reviews', 'INSERT') AS authenticated_can_insert_review,
  has_table_privilege('authenticated', 'public.student_registration_reviews', 'UPDATE') AS authenticated_can_update_review;

-- 6. Confirm only authenticated callers can execute the review RPC.
SELECT
  has_function_privilege(
    'authenticated',
    'private.review_student_registration(uuid,text,text)',
    'EXECUTE'
  ) AS authenticated_can_review,
  has_function_privilege(
    'anon',
    'private.review_student_registration(uuid,text,text)',
    'EXECUTE'
  ) AS anon_can_review;

-- 7. Confirm no registration was silently approved by the migration.
SELECT status, count(*) AS registration_count
FROM public.student_registrations
GROUP BY status
ORDER BY status;

-- 8. Confirm student identities correspond only to approved profiles.
SELECT count(*) AS inconsistent_student_identity_count
FROM public.student_profiles AS sp
JOIN public.profiles AS p ON p.id = sp.profile_id
WHERE p.role <> 'student'
   OR p.approval_status <> 'approved'
   OR p.organisation_id <> sp.organisation_id;
