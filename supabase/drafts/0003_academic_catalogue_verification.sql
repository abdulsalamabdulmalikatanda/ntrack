-- OnTels Academy — Draft 0003 read-only verification
-- Run only after Drafts 0001, 0002 and 0003 are deliberately applied to staging.

-- 1. Confirm all catalogue tables and the normalized registration join table.
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'programmes', 'academic_periods', 'courses', 'training_shifts',
    'training_batches', 'student_registration_courses'
  )
ORDER BY table_name;

-- 2. Confirm default shifts exist for OnTels Academy.
SELECT o.slug, s.name, s.sort_order, s.suggested_start_time, s.suggested_end_time
FROM public.organisations AS o
JOIN public.training_shifts AS s ON s.organisation_id = o.id
WHERE o.slug = 'ontels-academy'
ORDER BY s.sort_order;

-- 3. Confirm RLS is enabled on every Draft 0003 public table.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'programmes', 'academic_periods', 'courses', 'training_shifts',
    'training_batches', 'student_registration_courses'
  )
ORDER BY c.relname;

-- 4. Confirm authenticated browser clients cannot write catalogue data.
SELECT
  has_table_privilege('authenticated', 'public.programmes', 'INSERT') AS can_insert_programme,
  has_table_privilege('authenticated', 'public.courses', 'UPDATE') AS can_update_course,
  has_table_privilege('authenticated', 'public.training_batches', 'DELETE') AS can_delete_batch,
  has_table_privilege('authenticated', 'public.student_registration_courses', 'INSERT') AS can_insert_registration_course;

-- 5. Confirm cross-organisation composite foreign keys exist.
SELECT conrelid::regclass AS table_name, conname
FROM pg_catalog.pg_constraint
WHERE conname IN (
  'courses_programme_same_org_fk',
  'courses_period_same_org_fk',
  'training_batches_course_same_org_fk',
  'training_batches_period_same_org_fk',
  'training_batches_shift_same_org_fk',
  'student_registration_courses_registration_same_org_fk',
  'student_registration_courses_course_same_org_fk',
  'student_registrations_programme_same_org_fk'
)
ORDER BY conname;

-- 6. Review migration's name matching: unmatched/ambiguous signup selections.
SELECT
  r.id AS registration_id,
  course_name.value AS originally_selected_course,
  count(c.id) FILTER (WHERE c.is_active) AS active_title_matches
FROM public.student_registrations AS r
CROSS JOIN LATERAL pg_catalog.unnest(r.selected_course_names) AS course_name(value)
LEFT JOIN public.courses AS c
  ON c.organisation_id = r.organisation_id
 AND pg_catalog.lower(pg_catalog.btrim(c.title))
     = pg_catalog.lower(pg_catalog.btrim(course_name.value))
GROUP BY r.id, course_name.value
HAVING count(c.id) FILTER (WHERE c.is_active) <> 1
ORDER BY r.id, course_name.value;

-- 7. Confirm registration selections do not cross organisations.
SELECT count(*) AS cross_organisation_selection_count
FROM public.student_registration_courses AS src
JOIN public.student_registrations AS r ON r.id = src.registration_id
JOIN public.courses AS c ON c.id = src.course_id
WHERE src.organisation_id <> r.organisation_id
   OR src.organisation_id <> c.organisation_id;

-- 8. Confirm no unexpected seed catalogues were inserted.
SELECT
  (SELECT count(*) FROM public.programmes) AS programme_count,
  (SELECT count(*) FROM public.academic_periods) AS academic_period_count,
  (SELECT count(*) FROM public.courses) AS course_count,
  (SELECT count(*) FROM public.training_batches) AS batch_count;
