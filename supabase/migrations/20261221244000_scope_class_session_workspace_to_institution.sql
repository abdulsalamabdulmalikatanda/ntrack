-- Prevent Super Admin session workspace queries from spanning all institutions.
DO $migration$
DECLARE
  v_def text;
  v_old text;
BEGIN
  v_def := pg_catalog.pg_get_functiondef('public.list_class_session_workspace(date,date)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'if v_actor_role is null or v_actor_role not in (''admin'', ''super_admin'') then',
    'if v_actor_role is null or v_actor_role not in (''admin'', ''super_admin'') or v_actor_org is null then');
  v_def := replace(v_def,
    'if v_actor_role = ''admin'' and v_actor_org is null then
    raise exception ''Your Admin account is not linked to an organisation.''
      using errcode = ''42501'';
  end if;',
    '');
  v_def := replace(v_def,
    'where (v_actor_role = ''super_admin'' or s.organisation_id = v_actor_org)',
    'where s.organisation_id = v_actor_org');
  IF v_def = v_old THEN RAISE EXCEPTION 'Expected class-session workspace organisation guards were not found.'; END IF;
  EXECUTE v_def;
END;
$migration$;
