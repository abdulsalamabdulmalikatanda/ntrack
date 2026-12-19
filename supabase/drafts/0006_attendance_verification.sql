-- OnTels Academy — Draft 0006 read-only verification
-- Run only after Drafts 0001–0006 have been applied to a disposable test database.
-- This file contains SELECT statements only. It does not modify schema or data.

-- 1. Attendance tables exist.
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'attendance_records', 'qr_tokens', 'attendance_audit_logs'
  )
ORDER BY table_name;

-- 2. Key columns and types.
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'attendance_records' AND column_name IN (
      'session_id', 'student_profile_id', 'attendance_status',
      'check_in_at', 'check_in_method', 'check_out_at', 'finalized_at'
    ))
    OR (table_name = 'qr_tokens' AND column_name IN (
      'token_hash', 'token_type', 'student_profile_id', 'session_id',
      'expires_at', 'revoked_at'
    ))
    OR (table_name = 'attendance_audit_logs' AND column_name IN (
      'actor_profile_id', 'actor_role', 'action', 'reason', 'created_at'
    ))
  )
ORDER BY table_name, ordinal_position;

-- 3. Tenant-safe unique keys and foreign keys.
SELECT
  c.conrelid::regclass AS table_name,
  c.conname AS constraint_name,
  c.contype AS constraint_type,
  pg_catalog.pg_get_constraintdef(c.oid) AS definition
FROM pg_catalog.pg_constraint AS c
WHERE c.conname IN (
  'student_profiles_org_profile_unique',
  'batch_sessions_org_id_batch_unique',
  'batch_sessions_org_id_unique',
  'attendance_records_session_batch_same_org_fk',
  'attendance_records_batch_same_org_fk',
  'attendance_records_student_same_org_fk',
  'qr_tokens_student_same_org_fk',
  'qr_tokens_session_same_org_fk',
  'attendance_audit_session_same_org_fk',
  'attendance_audit_student_same_org_fk'
)
ORDER BY c.conname;

-- 4. Attendance indexes and duplicate prevention.
SELECT tablename, indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('attendance_records', 'qr_tokens', 'attendance_audit_logs')
ORDER BY tablename, indexname;

-- 5. RLS enabled on all attendance-sensitive tables.
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('attendance_records', 'qr_tokens', 'attendance_audit_logs')
ORDER BY c.relname;

-- 6. Policies expose read scopes only; QR tokens have no authenticated policy.
SELECT schemaname, tablename, policyname, cmd, roles, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('attendance_records', 'qr_tokens', 'attendance_audit_logs')
ORDER BY tablename, policyname;

-- 7. Trusted RPCs and scheduler function exist.
SELECT
  p.oid::regprocedure AS function_signature,
  p.prosecdef AS security_definer,
  p.proconfig AS function_settings
FROM pg_catalog.pg_proc AS p
JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'private'
  AND p.proname IN (
    'can_manage_batch_attendance',
    'issue_student_qr_credential',
    'issue_session_checkin_qr',
    'revoke_student_qr_credential',
    'student_check_in_with_session_qr',
    'staff_check_in_student',
    'check_out_attendance',
    'correct_attendance_status',
    'finalize_session_attendance',
    'refresh_attendance_states'
  )
ORDER BY p.proname, p.oid::regprocedure::text;

-- 8. Confirm only service_role can execute the scheduler automation function.
SELECT
  p.oid::regprocedure AS function_signature,
  pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AS authenticated_can_execute,
  pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
    AS service_role_can_execute
FROM pg_catalog.pg_proc AS p
JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'private'
  AND p.proname = 'refresh_attendance_states';

-- 9. Confirm audit mutation trigger is installed.
SELECT
  t.tgname,
  t.tgenabled,
  pg_catalog.pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_catalog.pg_trigger AS t
WHERE t.tgrelid = 'public.attendance_audit_logs'::regclass
  AND NOT t.tgisinternal
ORDER BY t.tgname;

-- 10. Confirm there are no raw QR credential columns.
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'qr_tokens'
ORDER BY ordinal_position;

-- Expected review outcomes:
-- * attendance_records has UNIQUE(session_id, student_profile_id).
-- * qr_tokens stores token_hash only, not a raw token.
-- * authenticated users can SELECT scoped attendance/audit rows but cannot
--   directly INSERT/UPDATE/DELETE attendance records or access qr_tokens.
-- * refresh_attendance_states is executable by service_role only.
-- * audit rows cannot be updated or deleted.
