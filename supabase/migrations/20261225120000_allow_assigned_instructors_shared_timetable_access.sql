-- Allow every currently assigned instructor to see and check in to their section's
-- published sessions. The timetable's named instructor remains useful metadata,
-- but active section assignment is the authoritative access rule for instructors.
DO $migration$
DECLARE
  v_definition text;
  v_old text := '        AND bt.instructor_profile_id = v_actor' || E'\n';
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'public.list_my_timetable()'::regprocedure
  ) INTO v_definition;

  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected instructor timetable filter was not found; refusing to apply an uncertain replacement.';
  END IF;

  v_definition := pg_catalog.replace(v_definition, v_old, '');
  EXECUTE v_definition;
END;
$migration$;

-- The session check-in RPC already verifies an active, date-valid assignment
-- to the session's section. Remove the additional single-instructor restriction
-- so an assigned assistant can independently complete their own attendance.
DO $migration$
DECLARE
  v_definition text;
  v_old text := E'  IF v_assigned_instructor IS NOT NULL AND v_assigned_instructor <> v_actor.id THEN\n    RAISE EXCEPTION ''This timetable session is assigned to another instructor.'' USING ERRCODE = ''42501'';\n  END IF;\n\n';
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'private.staff_session_check_in(uuid,text,text,double precision,double precision,numeric)'::regprocedure
  ) INTO v_definition;

  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected timetable instructor check was not found; refusing to apply an uncertain replacement.';
  END IF;

  v_definition := pg_catalog.replace(v_definition, v_old, '');
  EXECUTE v_definition;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
