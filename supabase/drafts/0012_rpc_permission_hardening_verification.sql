-- Draft 0012 verification — read-only checks
SELECT p.oid::regprocedure::text AS signature,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute,
       CASE
         WHEN p.proname = 'enrol_student_in_batch'
           THEN pg_get_functiondef(p.oid) LIKE '%v_actor_role IS NULL OR v_actor_role NOT IN%'
         WHEN p.proname IN ('issue_student_qr_credential','revoke_student_qr_credential')
           THEN pg_get_functiondef(p.oid) LIKE '%IF v_actor_role IS NULL THEN%'
         WHEN p.proname = 'check_out_attendance'
           THEN pg_get_functiondef(p.oid) LIKE '%v_actor_role IS NULL THEN%'
             AND pg_get_functiondef(p.oid) LIKE '%v_actor_role IS DISTINCT FROM ''student''%'
         ELSE false
       END AS null_role_guard_present
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'private'
  AND p.proname IN (
    'enrol_student_in_batch',
    'issue_student_qr_credential',
    'revoke_student_qr_credential',
    'check_out_attendance'
  )
ORDER BY p.proname;
