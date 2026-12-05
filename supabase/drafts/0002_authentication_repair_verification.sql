-- Read-only post-migration checks for Migration 0002.
-- Run only in staging after applying the migration.

-- 1. New profile columns and their defaults.
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name='profiles'
  AND column_name IN ('approval_status','approval_reviewed_by','approval_reviewed_at','approval_rejection_reason')
ORDER BY ordinal_position;

-- 2. Existing accounts should be approved; count any other statuses for review.
SELECT approval_status, role, count(*) AS profile_count
FROM public.profiles
GROUP BY approval_status, role
ORDER BY role, approval_status;

-- 3. Signup trigger points to the replacement function.
SELECT t.tgname, p.proname, pg_get_functiondef(p.oid) AS function_definition
FROM pg_trigger t
JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_proc p ON p.oid=t.tgfoid
WHERE n.nspname='auth' AND c.relname='users'
  AND t.tgname='on_auth_user_created' AND NOT t.tgisinternal;

-- 4. Function security and execution grants.
SELECT p.proname,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('handle_new_user','guard_profile_security_fields','review_student_registration')
ORDER BY p.proname;

-- 5. Profile grant baseline: authenticated should remain SELECT-only.
SELECT
  has_table_privilege('anon','public.profiles','SELECT') AS anon_select,
  has_table_privilege('authenticated','public.profiles','SELECT') AS authenticated_select,
  has_table_privilege('authenticated','public.profiles','INSERT') AS authenticated_insert,
  has_table_privilege('authenticated','public.profiles','UPDATE') AS authenticated_update,
  has_table_privilege('authenticated','public.profiles','DELETE') AS authenticated_delete,
  has_table_privilege('service_role','public.profiles','UPDATE') AS service_role_update;

-- 6. Student sequence/trigger remains available.
SELECT to_regclass('public.student_number_seq') AS student_number_sequence;
SELECT trigger_name, event_object_table
FROM information_schema.triggers
WHERE trigger_schema='public' AND event_object_table='students'
  AND trigger_name='set_student_number';

-- 7. Confirm review RPC signature.
SELECT pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_function_result(p.oid) AS result_type
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='review_student_registration';

-- Expected: existing profiles default approved; new signup trigger inserts pending
-- student profiles for OnTells; only service_role can execute review RPC;
-- anon/authenticated cannot execute trigger helpers directly; authenticated profile
-- writes remain false; student-number trigger and sequence remain present.
