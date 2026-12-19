-- Read-only verification for Migration 0003. Run in staging after applying.
SELECT
  (SELECT count(*) FROM public.classes) AS legacy_classes,
  (SELECT count(*) FROM public.courses) AS courses,
  (SELECT count(*) FROM public.courses c
    JOIN public.classes old ON old.id=c.legacy_class_id
    WHERE c.id=old.id
      AND c.organisation_id=old.organisation_id
      AND c.name=old.name AND c.code=old.code) AS matching_legacy_courses,
  (SELECT count(*) FROM public.courses WHERE legacy_class_id IS NULL) AS courses_without_legacy_link,
  (SELECT count(*) FROM public.training_shifts) AS shifts,
  (SELECT count(*) FROM public.training_batches) AS batches;

SELECT o.slug, s.code, s.name, s.start_time, s.end_time, s.is_system_default
FROM public.training_shifts s
JOIN public.organisations o ON o.id=s.organisation_id
ORDER BY o.slug,s.start_time;

SELECT c.relname AS table_name,c.relrowsecurity AS rls_enabled,
       has_table_privilege('anon',c.oid,'SELECT') AS anon_select,
       has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
       has_table_privilege('service_role',c.oid,'SELECT') AS service_role_select
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'
  AND c.relname IN ('courses','training_shifts','training_batches')
ORDER BY c.relname;

-- Expected for the currently audited database: 29 legacy classes, 29 courses,
-- 29 exact legacy matches, 0 courses without legacy links, 3 shifts, 0 batches.
-- All three new tables have RLS enabled; anon/authenticated have no direct SELECT;
-- service_role can read them. Confirm that no existing enrolment or attendance
-- rows changed by comparing their baseline counts from the pre-migration audit.
