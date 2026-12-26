-- Keep audit history append-only for application/service roles.
-- The service role may insert and read audit records, but cannot rewrite,
-- remove, or truncate either audit table.
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.attendance_audit_logs FROM service_role;

COMMENT ON TABLE public.audit_logs IS
  'Append-only institutional audit history. Retention policy: indefinite; no automatic deletion or archival is configured.';
COMMENT ON TABLE public.attendance_audit_logs IS
  'Append-only attendance audit history. Retention policy: indefinite; no automatic deletion or archival is configured.';
