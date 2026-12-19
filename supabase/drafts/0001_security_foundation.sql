-- OnTells / N-Track
-- Migration 0001: security foundation (conservative phase)
-- REVIEW DRAFT. Do not apply until backup and staging verification pass.
-- Target project: gimfkmqogsypepjeqldq
--
-- Removes anonymous table/function/sequence access and direct authenticated writes.
-- Existing RLS policies and all data/schema/triggers/jobs remain unchanged.
-- This is intentionally conservative because legacy profiles still have NULL organisation_id.

BEGIN;

-- Existing public tables: no anonymous access; authenticated read-only.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;

-- Existing sequences: no direct client access.
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM authenticated;

-- Remove direct anonymous/client function execution by default.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;

-- Existing RLS policies rely on these read-only identity helpers.
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_organisation_id() TO authenticated;

-- Trusted backend retains function execution; postgres-owned cron is unchanged.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Tighten future objects created by observed owners.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

COMMIT;

-- Deliberately not changed: rows, schema, constraints, RLS policies, triggers,
-- cron jobs, foreign keys, and historical records.
-- Known limitation: some existing admin SELECT policies are not organisation-scoped.
-- Resolve legacy organisation mappings and replace policies in the later RLS migration.
