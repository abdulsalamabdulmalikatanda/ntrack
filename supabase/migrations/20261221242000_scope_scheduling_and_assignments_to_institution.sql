-- Scope scheduling and instructor-assignment mutations to the actor's institution.
-- The original function bodies are retained; only the missing Super Admin
-- organisation checks are strengthened.

DO $migration$
DECLARE
  v_def text;
  v_old text;
BEGIN
  v_def := pg_catalog.pg_get_functiondef('private.assign_instructor_to_batch(uuid,uuid,text,date,date)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'if v_actor_role=''admin'' and v_actor_org is distinct from v_batch_org then',
    'if v_actor_org is distinct from v_batch_org then');
  IF v_def = v_old THEN RAISE EXCEPTION 'Expected assignment-creation guard was not found.'; END IF;
  EXECUTE v_def;

  v_def := pg_catalog.pg_get_functiondef('private.manage_batch_instructor_assignment(text,uuid,uuid,uuid,text,date,date,text)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'if v_actor_role=''admin'' and v_actor_org is distinct from v_assignment.organisation_id then',
    'if v_actor_org is distinct from v_assignment.organisation_id then');
  IF v_def = v_old THEN RAISE EXCEPTION 'Expected assignment-status guard was not found.'; END IF;
  EXECUTE v_def;

  v_def := pg_catalog.pg_get_functiondef('private.cancel_batch_session(uuid,text)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'if v_actor_role is null or v_actor_role not in (''admin'', ''super_admin'') then',
    'if v_actor_role is null or v_actor_role not in (''admin'', ''super_admin'') or v_actor_org is null then');
  v_def := replace(v_def,
    'if v_actor_role = ''admin''
     and v_actor_org is distinct from v_session.organisation_id then',
    'if v_actor_org is distinct from v_session.organisation_id then');
  IF v_def = v_old THEN RAISE EXCEPTION 'Expected session-cancellation guards were not found.'; END IF;
  EXECUTE v_def;

  v_def := pg_catalog.pg_get_functiondef('private.pause_batch_timetable(uuid,text)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'IF v_actor_role IS NULL OR v_actor_role NOT IN (''admin'', ''super_admin'') THEN',
    'IF v_actor_role IS NULL OR v_actor_role NOT IN (''admin'', ''super_admin'') OR v_actor_org IS NULL THEN');
  v_def := replace(v_def,
    'IF v_actor_role = ''admin'' AND v_actor_org IS DISTINCT FROM v_timetable.organisation_id THEN',
    'IF v_actor_org IS DISTINCT FROM v_timetable.organisation_id THEN');
  IF v_def = v_old THEN RAISE EXCEPTION 'Expected timetable-pause guards were not found.'; END IF;
  EXECUTE v_def;

  v_def := pg_catalog.pg_get_functiondef('private.publish_batch_timetable(uuid)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'IF v_actor_role IS NULL OR v_actor_role NOT IN (''admin'', ''super_admin'') THEN',
    'IF v_actor_role IS NULL OR v_actor_role NOT IN (''admin'', ''super_admin'') OR v_actor_org IS NULL THEN');
  v_def := replace(v_def,
    'IF v_actor_role = ''admin'' AND v_actor_org IS DISTINCT FROM v_timetable.organisation_id THEN',
    'IF v_actor_org IS DISTINCT FROM v_timetable.organisation_id THEN');
  IF v_def = v_old THEN RAISE EXCEPTION 'Expected timetable-publish guards were not found.'; END IF;
  EXECUTE v_def;
END;
$migration$;
