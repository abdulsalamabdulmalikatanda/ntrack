-- OnTels Academy — Draft 0005 read-only verification
-- Run only after Drafts 0001–0005 have been deliberately applied to staging.

-- 1. Confirm timetable and session tables exist.
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('batch_timetables', 'batch_sessions')
ORDER BY table_name;

-- 2. Confirm RLS is enabled.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('batch_timetables', 'batch_sessions')
ORDER BY c.relname;

-- 3. Confirm idempotency and lookup indexes.
SELECT indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'batch_sessions_timetable_date_unique',
    'batch_sessions_batch_date_idx',
    'batch_sessions_due_state_idx',
    'batch_timetables_batch_status_idx'
  )
ORDER BY indexname;

-- 4. Confirm tenant-safe timetable/session relationships.
SELECT conrelid::regclass AS table_name, conname
FROM pg_catalog.pg_constraint
WHERE conname IN (
  'batch_timetables_batch_same_org_fk',
  'batch_timetables_org_id_unique',
  'batch_timetables_org_id_batch_unique',
  'batch_sessions_timetable_batch_same_org_fk',
  'batch_sessions_batch_same_org_fk'
)
ORDER BY conname;

-- 5. Confirm browser clients cannot write timetable or session rows.
SELECT
  has_table_privilege('authenticated', 'public.batch_timetables', 'INSERT') AS can_insert_timetable,
  has_table_privilege('authenticated', 'public.batch_timetables', 'UPDATE') AS can_update_timetable,
  has_table_privilege('authenticated', 'public.batch_sessions', 'INSERT') AS can_insert_session,
  has_table_privilege('authenticated', 'public.batch_sessions', 'UPDATE') AS can_update_session;

-- 6. Confirm scheduler functions are not executable by browser users.
SELECT
  has_function_privilege('authenticated', 'private.generate_batch_sessions(date,date,uuid)', 'EXECUTE') AS authenticated_can_generate,
  has_function_privilege('authenticated', 'private.refresh_batch_session_states(timestamp with time zone)', 'EXECUTE') AS authenticated_can_refresh,
  has_function_privilege('service_role', 'private.generate_batch_sessions(date,date,uuid)', 'EXECUTE') AS service_role_can_generate,
  has_function_privilege('service_role', 'private.refresh_batch_session_states(timestamp with time zone)', 'EXECUTE') AS service_role_can_refresh;

-- 7. Confirm authenticated users can invoke checked publish/pause operations.
SELECT
  has_function_privilege('authenticated', 'private.publish_batch_timetable(uuid)', 'EXECUTE') AS authenticated_can_publish,
  has_function_privilege('authenticated', 'private.pause_batch_timetable(uuid,text)', 'EXECUTE') AS authenticated_can_pause,
  has_function_privilege('anon', 'private.publish_batch_timetable(uuid)', 'EXECUTE') AS anon_can_publish;

-- 8. Confirm no schedule or session data was seeded by the migration.
SELECT
  (SELECT count(*) FROM public.batch_timetables) AS timetable_count,
  (SELECT count(*) FROM public.batch_sessions) AS session_count;

-- 9. Inspect session state constraints.
SELECT conname, pg_catalog.pg_get_constraintdef(oid)
FROM pg_catalog.pg_constraint
WHERE conrelid = 'public.batch_sessions'::regclass
ORDER BY conname;

-- 10. Confirm no exclusion constraint prevents overlapping instructor sessions.
SELECT count(*) AS instructor_overlap_exclusion_constraint_count
FROM pg_catalog.pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND contype = 'x'
  AND conrelid IN (
    'public.batch_timetables'::regclass,
    'public.batch_sessions'::regclass
  );
