-- Verification for Draft Migration 0010.
-- Each function should read organisations.timezone and have no Lagos literal.
SELECT 'review_student_registration' AS function_name,
  pg_catalog.pg_get_functiondef('private.review_student_registration(uuid,text,text)'::regprocedure) LIKE '%o.timezone%' AS reads_organisation_timezone,
  pg_catalog.pg_get_functiondef('private.review_student_registration(uuid,text,text)'::regprocedure) NOT LIKE '%Africa/Lagos%' AS no_hard_coded_lagos
UNION ALL
SELECT 'assign_instructor_to_batch',
  pg_catalog.pg_get_functiondef('private.assign_instructor_to_batch(uuid,uuid,text,date,date)'::regprocedure) LIKE '%o.timezone%',
  pg_catalog.pg_get_functiondef('private.assign_instructor_to_batch(uuid,uuid,text,date,date)'::regprocedure) NOT LIKE '%Africa/Lagos%'
UNION ALL
SELECT 'enrol_student_in_batch',
  pg_catalog.pg_get_functiondef('private.enrol_student_in_batch(uuid,uuid,date,text)'::regprocedure) LIKE '%o.timezone%',
  pg_catalog.pg_get_functiondef('private.enrol_student_in_batch(uuid,uuid,date,text)'::regprocedure) NOT LIKE '%Africa/Lagos%';


-- Date defaults that previously assumed Africa/Lagos must be removed.
SELECT table_name, column_name, column_default IS NULL AS default_removed
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('student_profiles', 'admission_date'),
    ('batch_instructors', 'starts_on'),
    ('batch_enrolments', 'starts_on')
  )
ORDER BY table_name, column_name;
