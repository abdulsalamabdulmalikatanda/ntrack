-- Verification for Draft Migration 0010.
-- Confirm the review function contains no hard-coded Africa/Lagos timezone and
-- does reference the organisation timezone column.
SELECT
  pg_catalog.pg_get_functiondef(
    'private.review_student_registration(uuid,text,text)'::regprocedure
  ) LIKE '%o.timezone%' AS reads_organisation_timezone,
  pg_catalog.pg_get_functiondef(
    'private.review_student_registration(uuid,text,text)'::regprocedure
  ) NOT LIKE '%Africa/Lagos%' AS has_no_hard_coded_lagos_timezone;
