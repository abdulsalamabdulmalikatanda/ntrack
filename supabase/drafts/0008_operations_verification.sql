-- OnTels Academy — Draft 0008 read-only verification
-- Run only after Drafts 0001–0008 have been applied to a disposable test project.
-- SELECT statements only; this file does not modify schema or data.

-- 1. Confirm supporting tables and RLS.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'account_invitations','absence_notifications','device_registrations',
    'certificates','audit_logs'
  )
ORDER BY c.relname;

-- 2. Confirm browser privileges are limited.
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN (
    'account_invitations','absence_notifications','device_registrations',
    'certificates','audit_logs'
  )
  AND grantee IN ('anon','authenticated','service_role')
ORDER BY table_name, grantee, privilege_type;

-- 3. Confirm scoped read policies and private invitation/audit tables.
SELECT schemaname, tablename, policyname, cmd, roles, qual, with_check
FROM pg_catalog.pg_policies
WHERE (schemaname = 'public' AND tablename IN (
  'account_invitations','absence_notifications','device_registrations',
  'certificates','audit_logs'
))
OR (schemaname = 'storage' AND tablename = 'objects')
ORDER BY schemaname, tablename, policyname;

-- 4. Confirm absence queue trigger.
SELECT t.tgname, t.tgenabled, pg_catalog.pg_get_triggerdef(t.oid)
FROM pg_catalog.pg_trigger AS t
WHERE t.tgrelid = 'public.attendance_records'::regclass
  AND t.tgname = 'attendance_queue_absence_notification';

-- 5. Confirm audit log append-only trigger.
SELECT t.tgname, t.tgenabled, pg_catalog.pg_get_triggerdef(t.oid)
FROM pg_catalog.pg_trigger AS t
WHERE t.tgrelid = 'public.audit_logs'::regclass
  AND t.tgname = 'audit_logs_append_only';

-- 6. Confirm certificates can only be revoked, not edited/deleted.
SELECT t.tgname, t.tgenabled, pg_catalog.pg_get_triggerdef(t.oid)
FROM pg_catalog.pg_trigger AS t
WHERE t.tgrelid = 'public.certificates'::regclass
  AND t.tgname = 'certificates_immutable_after_issue';

-- 7. Confirm private Storage buckets exist (provisioned separately).
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id IN ('profile-photos','id-cards','certificates')
ORDER BY id;

-- 8. Confirm no browser policies exist for generated ID/certificate files.
SELECT policyname, cmd, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND (qual ILIKE '%id-cards%' OR qual ILIKE '%certificates%'
       OR with_check ILIKE '%id-cards%' OR with_check ILIKE '%certificates%');

-- 9. Confirm notification and certificate indexes.
SELECT schemaname, tablename, indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('absence_notifications','certificates','device_registrations')
ORDER BY tablename, indexname;

-- Expected:
-- * Five operational tables exist with RLS enabled.
-- * account_invitations and audit_logs have no authenticated/anon privileges.
-- * Absence notifications, devices and certificates are SELECT-only for authenticated.
-- * Absent attendance rows enqueue one notification; repeated trigger execution
--   cannot create duplicates due to attendance_record_id uniqueness.
-- * Audit logs reject UPDATE/DELETE.
-- * Only profile-photo operations have browser Storage policies.
-- * Private buckets are provisioned separately; no public buckets are used.
