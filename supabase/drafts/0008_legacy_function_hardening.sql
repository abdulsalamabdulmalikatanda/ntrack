-- OnTells Academy — Migration 0008: legacy function execution and search-path hardening
-- REVIEW DRAFT ONLY. Apply after 0007 in a validated staging database.
-- No tables, rows, triggers, or cron schedules are changed.

BEGIN;

-- Pin a known search path for the ten legacy functions flagged by the
-- 2026-12-04 Supabase Security Advisor. pg_catalog is first; public is explicit.
ALTER FUNCTION public.generate_course_code() SET search_path = pg_catalog, public;
ALTER FUNCTION public.mark_absent_students() SET search_path = pg_catalog, public;
ALTER FUNCTION public.log_audit_action() SET search_path = pg_catalog, public;
ALTER FUNCTION public.enforce_role_integrity() SET search_path = pg_catalog, public;
ALTER FUNCTION public.generate_student_number() SET search_path = pg_catalog, public;
ALTER FUNCTION public.calculate_session_cutoff() SET search_path = pg_catalog, public;
ALTER FUNCTION public.auto_close_sessions() SET search_path = pg_catalog, public;
ALTER FUNCTION public.generate_daily_sessions() SET search_path = pg_catalog, public;
ALTER FUNCTION public.block_fake_absent() SET search_path = pg_catalog, public;
ALTER FUNCTION public.check_single_open_session() SET search_path = pg_catalog, public;

-- These legacy functions are not public API endpoints. Their trigger invocations
-- and the existing postgres-owned cron job do not require client EXECUTE grants.
REVOKE EXECUTE ON FUNCTION public.generate_course_code() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.mark_absent_students() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.log_audit_action() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.enforce_role_integrity() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.generate_student_number() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.calculate_session_cutoff() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.auto_close_sessions() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.generate_daily_sessions() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.block_fake_absent() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.check_single_open_session() FROM PUBLIC,anon,authenticated,service_role;

-- Old identity helpers are replaced by private-schema RLS helpers in 0007.
-- Keep them unavailable to API roles after the old policies have been removed.
REVOKE EXECUTE ON FUNCTION public.current_organisation_id() FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC,anon,authenticated,service_role;

-- Legacy attendance is superseded by record_batch_attendance. It does not verify
-- the actor's identity and must never be exposed through the Data API.
REVOKE EXECUTE ON FUNCTION public.record_attendance(uuid,uuid,timestamp with time zone)
  FROM PUBLIC,anon,authenticated,service_role;

-- Session generation is invoked by the existing pg_cron job as its postgres
-- owner. No browser or service-role invocation is needed.
REVOKE EXECUTE ON FUNCTION public.sync_today_sessions()
  FROM PUBLIC,anon,authenticated,service_role;

-- Signup and audit/role trigger functions are invoked by triggers, not clients.
-- Migration 0002 replaces handle_new_user with a hardened trigger implementation.
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC,anon,authenticated,service_role;

COMMIT;

-- Important known legacy defect: mark_absent_students() does not constrain its
-- candidate list to students enrolled in each session and conflicts with the
-- block_fake_absent trigger. It is intentionally not scheduled or executable by
-- API roles. Do not re-enable it; the batch-specific absence finaliser in 0006
-- uses the session's batch enrolments.
