-- Keep instructor personal timetables restricted to the instructor assigned
-- directly to each published timetable, and expose the server's check-in cutoff
-- so the interface can disable expired check-in actions accurately.
CREATE OR REPLACE FUNCTION public.list_my_timetable()
RETURNS TABLE(
  id uuid,
  organisation_id uuid,
  batch_id uuid,
  title text,
  schedule_type text,
  weekday_numbers smallint[],
  one_time_date date,
  starts_on date,
  ends_on date,
  start_time time without time zone,
  end_time time without time zone,
  room text,
  meeting_url text,
  delivery_mode text,
  status text,
  instructor_profile_id uuid,
  section_name text,
  course_code text,
  course_title text,
  academic_period_name text,
  instructor_name text,
  timezone text,
  sessions jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_role text;
BEGIN
  SELECT p.role INTO v_role
  FROM public.profiles p
  WHERE p.id = v_actor AND p.is_active = true;

  IF v_actor IS NULL OR v_role NOT IN ('student', 'instructor') THEN
    RAISE EXCEPTION 'Only active students and instructors can view a personal timetable.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    bt.id,
    bt.organisation_id,
    bt.batch_id,
    bt.title,
    bt.schedule_type,
    bt.weekday_numbers,
    bt.one_time_date,
    bt.starts_on,
    bt.ends_on,
    bt.start_time,
    bt.end_time,
    bt.room,
    bt.meeting_url,
    bt.delivery_mode,
    bt.status,
    bt.instructor_profile_id,
    tb.display_name,
    c.code,
    c.title,
    ap.name,
    instructor.full_name,
    o.timezone,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'session_date', s.session_date,
          'starts_at', s.starts_at,
          'ends_at', s.ends_at,
          'closeout_due_at', s.closeout_due_at,
          'status', s.status
        )
        ORDER BY s.starts_at
      )
      FROM (
        SELECT
          bs.id,
          bs.session_date,
          bs.starts_at,
          bs.ends_at,
          bs.closeout_due_at,
          bs.status
        FROM public.batch_sessions bs
        WHERE bs.timetable_id = bt.id
          AND bs.session_date >= timezone(o.timezone, now())::date
          AND bs.status <> 'cancelled'
        ORDER BY bs.starts_at
        LIMIT 3
      ) s
    ), '[]'::jsonb)
  FROM public.batch_timetables bt
  JOIN public.training_batches tb
    ON tb.id = bt.batch_id AND tb.organisation_id = bt.organisation_id
  JOIN public.courses c
    ON c.id = tb.course_id AND c.organisation_id = bt.organisation_id
  JOIN public.organisations o
    ON o.id = bt.organisation_id
  LEFT JOIN public.academic_periods ap
    ON ap.id = tb.academic_period_id AND ap.organisation_id = bt.organisation_id
  LEFT JOIN public.profiles instructor
    ON instructor.id = bt.instructor_profile_id
  WHERE bt.status = 'published'
    AND (
      (
        v_role = 'student'
        AND EXISTS (
          SELECT 1
          FROM public.batch_enrolments e
          WHERE e.organisation_id = bt.organisation_id
            AND e.batch_id = bt.batch_id
            AND e.student_profile_id = v_actor
            AND e.status = 'active'
            AND e.starts_on <= timezone(o.timezone, now())::date
            AND (e.ends_on IS NULL OR e.ends_on >= timezone(o.timezone, now())::date)
        )
      )
      OR
      (
        v_role = 'instructor'
        AND bt.instructor_profile_id = v_actor
        AND EXISTS (
          SELECT 1
          FROM public.batch_instructors bi
          WHERE bi.organisation_id = bt.organisation_id
            AND bi.batch_id = bt.batch_id
            AND bi.instructor_profile_id = v_actor
            AND bi.status = 'active'
            AND bi.starts_on <= timezone(o.timezone, now())::date
            AND (bi.ends_on IS NULL OR bi.ends_on >= timezone(o.timezone, now())::date)
        )
      )
    )
  ORDER BY bt.start_time, tb.display_name;
END;
$function$;
