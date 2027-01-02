-- OnTels Academy — Draft 0004 read-only verification
-- Run only after Drafts 0001–0004 have been deliberately applied to staging.

-- 1. Confirm assignment and enrolment tables exist.
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('batch_instructors', 'batch_enrolments')
ORDER BY table_name;

-- 2. Confirm RLS is enabled.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('batch_instructors', 'batch_enrolments')
ORDER BY c.relname;

-- 3. Confirm unique active lead and one active batch per student/course.
SELECT indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'batch_instructors_one_active_lead_per_batch',
    'batch_instructors_unique_active_pair',
    'batch_enrolments_one_active_batch_per_course'
  )
ORDER BY indexname;

-- 4. Confirm tenant-safe foreign keys.
SELECT conrelid::regclass AS table_name, conname
FROM pg_catalog.pg_constraint
WHERE conname IN (
  'profiles_org_id_id_unique',
  'student_profiles_org_profile_unique',
  'batch_instructors_batch_same_org_fk',
  'batch_instructors_profile_same_org_fk',
  'batch_instructors_assigner_same_org_fk',
  'batch_enrolments_batch_same_org_fk',
  'batch_enrolments_student_same_org_fk',
  'batch_enrolments_course_same_org_fk',
  'batch_enrolments_enroller_same_org_fk'
)
ORDER BY conname;

-- 5. Confirm browser clients cannot write assignment/enrolment history.
SELECT
  has_table_privilege('authenticated', 'public.batch_instructors', 'INSERT') AS can_insert_assignment,
  has_table_privilege('authenticated', 'public.batch_instructors', 'UPDATE') AS can_update_assignment,
  has_table_privilege('authenticated', 'public.batch_enrolments', 'INSERT') AS can_insert_enrolment,
  has_table_privilege('authenticated', 'public.batch_enrolments', 'UPDATE') AS can_update_enrolment;

-- 6. Confirm trusted RPC execution grants.
SELECT
  has_function_privilege('authenticated', 'private.assign_instructor_to_batch(uuid,uuid,text,date,date)', 'EXECUTE') AS can_assign_instructor,
  has_function_privilege('authenticated', 'private.enrol_student_in_batch(uuid,uuid,date,text)', 'EXECUTE') AS can_enrol_student,
  has_function_privilege('anon', 'private.assign_instructor_to_batch(uuid,uuid,text,date,date)', 'EXECUTE') AS anon_can_assign;

-- 7. Confirm no existing student/instructor was auto-assigned.
SELECT
  (SELECT count(*) FROM public.batch_instructors) AS assignment_count,
  (SELECT count(*) FROM public.batch_enrolments) AS enrolment_count;

-- 8. Confirm each active enrolment's course matches its batch.
SELECT count(*) AS mismatched_active_enrolment_count
FROM public.batch_enrolments AS e
JOIN public.training_batches AS b ON b.id = e.batch_id
WHERE e.status = 'active'
  AND (e.course_id <> b.course_id OR e.organisation_id <> b.organisation_id);

-- 9. Confirm instructor review history permits instructor actors.
SELECT pg_catalog.pg_get_constraintdef(oid)
FROM pg_catalog.pg_constraint
WHERE conname = 'student_registration_reviews_actor_role_check';
