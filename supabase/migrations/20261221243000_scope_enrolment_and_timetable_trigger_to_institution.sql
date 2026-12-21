-- Ensure Super Admins are institution-scoped in enrolment and timetable triggers.
DO $migration$
DECLARE
  v_def text;
  v_old text;
BEGIN
  v_def := pg_catalog.pg_get_functiondef('private.enrol_student_in_batch(uuid,uuid,date,text)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'IF v_actor_role IS NULL OR v_actor_role NOT IN (''admin'', ''super_admin'') THEN',
    'IF v_actor_role IS NULL OR v_actor_role NOT IN (''admin'', ''super_admin'') OR v_actor_org IS NULL THEN');
  v_def := replace(v_def,
    'IF v_actor_role = ''admin'' AND v_actor_org IS DISTINCT FROM v_batch.organisation_id THEN',
    'IF v_actor_org IS DISTINCT FROM v_batch.organisation_id THEN');
  IF v_def = v_old THEN RAISE EXCEPTION 'Expected student-enrolment guards were not found.'; END IF;
  EXECUTE v_def;

  v_def := pg_catalog.pg_get_functiondef('private.validate_batch_timetable()'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'IF v_actor_role IS NULL OR v_actor_role NOT IN (''admin'', ''super_admin'')
     OR (v_actor_role = ''admin'' AND v_actor_org IS DISTINCT FROM NEW.organisation_id) THEN',
    'IF v_actor_role IS NULL OR v_actor_role NOT IN (''admin'', ''super_admin'')
     OR v_actor_org IS DISTINCT FROM NEW.organisation_id THEN');
  IF v_def = v_old THEN RAISE EXCEPTION 'Expected timetable-trigger guard was not found.'; END IF;
  EXECUTE v_def;
END;
$migration$;
