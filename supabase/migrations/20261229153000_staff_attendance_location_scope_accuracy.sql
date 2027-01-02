-- Make staff physical check-in respect each branch's staff scope and GPS accuracy limit.
CREATE OR REPLACE FUNCTION private.staff_self_check_in(p_latitude double precision, p_longitude double precision, p_accuracy_meters numeric)
 RETURNS TABLE(attendance_record_id uuid, attendance_date date, check_in_at timestamp with time zone, distance_from_institution_meters numeric, allowed_radius_meters smallint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_org public.organisations%ROWTYPE;
  v_location public.organisation_staff_attendance_locations%ROWTYPE;
  v_attendance_date date;
  v_distance double precision;
  v_record public.staff_attendance_records%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.role = 'instructor'
    AND p.organisation_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active, approved Instructor account is required to check in.' USING ERRCODE = '42501';
  END IF;

  SELECT o.* INTO v_org
  FROM public.organisations o
  WHERE o.id = v_actor.organisation_id AND o.is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The institution is not active.' USING ERRCODE = '55000';
  END IF;

  IF p_latitude IS NULL OR p_longitude IS NULL
     OR p_latitude < -90 OR p_latitude > 90
     OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'Your device did not provide a valid location. Enable location services and try again.' USING ERRCODE = '22023';
  END IF;
  IF p_accuracy_meters IS NULL OR p_accuracy_meters < 0 OR p_accuracy_meters > v_location.max_location_accuracy_meters THEN
    RAISE EXCEPTION 'Your location reading is not accurate enough. Move to an open area and try again.' USING ERRCODE = '22023';
  END IF;

  SELECT l.* INTO v_location
  FROM public.organisation_staff_attendance_locations l
  WHERE l.organisation_id = v_org.id
    AND l.is_active = true
    AND l.supports_staff_attendance = true
    AND l.latitude IS NOT NULL
    AND l.longitude IS NOT NULL
  ORDER BY 6371000 * 2 * pg_catalog.asin(pg_catalog.sqrt(least(1, greatest(0,
      pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude - l.latitude::double precision) / 2), 2)
      + pg_catalog.cos(pg_catalog.radians(l.latitude::double precision))
      * pg_catalog.cos(pg_catalog.radians(p_latitude))
      * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude - l.longitude::double precision) / 2), 2)
    ))))
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The institution has no active attendance geofence with verified coordinates.' USING ERRCODE = '55000';
  END IF;

  v_distance := 6371000 * 2 * pg_catalog.asin(pg_catalog.sqrt(least(1, greatest(0,
      pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude - v_location.latitude::double precision) / 2), 2)
      + pg_catalog.cos(pg_catalog.radians(v_location.latitude::double precision))
      * pg_catalog.cos(pg_catalog.radians(p_latitude))
      * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude - v_location.longitude::double precision) / 2), 2)
    ))));

  IF v_distance > v_location.radius_meters THEN
    RAISE EXCEPTION 'You are outside all active institution attendance areas. Move closer to an approved institution location and try again.' USING ERRCODE = '42501';
  END IF;

  v_attendance_date := (pg_catalog.now() AT TIME ZONE v_org.timezone)::date;
  INSERT INTO public.staff_attendance_records
    (organisation_id, staff_profile_id, attendance_date, check_in_at, check_in_method,
     location_accuracy_meters, distance_from_institution_meters, allowed_radius_meters)
  VALUES
    (v_org.id, v_actor.id, v_attendance_date, pg_catalog.now(), 'location_self_check_in',
     p_accuracy_meters, pg_catalog.round(v_distance::numeric, 2), v_location.radius_meters)
  ON CONFLICT (organisation_id, staff_profile_id, attendance_date) DO NOTHING
  RETURNING * INTO v_record;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Your attendance has already been checked in for today.' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.audit_logs
    (organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id,
     outcome, reason, metadata)
  VALUES
    (v_org.id, v_actor.id, 'instructor', 'staff_attendance.checked_in',
     'attendance', v_record.id, 'success',
     'Staff member completed their own location-verified physical check-in.',
     pg_catalog.jsonb_build_object(
       'method', 'location_self_check_in',
       'distance_meters', pg_catalog.round(v_distance::numeric, 2),
       'accuracy_meters', p_accuracy_meters,
       'allowed_radius_meters', v_location.radius_meters,
       'attendance_location_id', v_location.id,
       'attendance_location_name', v_location.name
     ));

  RETURN QUERY
  SELECT v_record.id, v_record.attendance_date, v_record.check_in_at,
         v_record.distance_from_institution_meters, v_record.allowed_radius_meters;
END;
$function$
;

CREATE OR REPLACE FUNCTION private.staff_session_check_in(p_session_id uuid, p_delivery_mode text, p_installation_id_hash text, p_latitude double precision DEFAULT NULL::double precision, p_longitude double precision DEFAULT NULL::double precision, p_accuracy_meters numeric DEFAULT NULL::numeric)
 RETURNS TABLE(attendance_record_id uuid, session_id uuid, attendance_status text, checked_in_at timestamp with time zone, verification_method text, location_accuracy_meters numeric, distance_from_institution_meters numeric, allowed_radius_meters smallint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_org public.organisations%ROWTYPE;
  v_location public.organisation_staff_attendance_locations%ROWTYPE;
  v_session public.batch_sessions%ROWTYPE;
  v_timetable_mode text;
  v_timetable_status text;
  v_a double precision;
  v_distance double precision;
  v_record public.staff_session_attendance_records%ROWTYPE;
  v_now timestamptz := pg_catalog.now();
  v_method text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to check in.' USING ERRCODE = '28000';
  END IF;

  IF p_delivery_mode NOT IN ('in_person', 'online') THEN
    RAISE EXCEPTION 'Choose physical or online attendance for this class session.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_actor
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.role = 'instructor'
    AND p.organisation_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active, approved Instructor account is required.' USING ERRCODE = '42501';
  END IF;

  SELECT o.* INTO v_org
  FROM public.organisations o
  WHERE o.id = v_actor.organisation_id AND o.is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The institution is not active.' USING ERRCODE = '55000';
  END IF;

  PERFORM private.assert_current_device_approved(p_installation_id_hash);

  SELECT bs.* INTO v_session
  FROM public.batch_sessions bs
  WHERE bs.id = p_session_id AND bs.organisation_id = v_org.id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This scheduled class session could not be found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT bt.delivery_mode, bt.status
    INTO v_timetable_mode, v_timetable_status
  FROM public.batch_timetables bt
  WHERE bt.id = v_session.timetable_id AND bt.organisation_id = v_org.id;

  IF v_timetable_status <> 'published' THEN
    RAISE EXCEPTION 'Attendance is available only for published timetable sessions.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    (p_delivery_mode = 'in_person' AND v_timetable_mode IN ('in_person', 'hybrid'))
    OR
    (p_delivery_mode = 'online' AND v_timetable_mode IN ('online', 'hybrid'))
  ) THEN
    RAISE EXCEPTION 'The selected attendance mode does not match this timetable.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.batch_instructors bi
    WHERE bi.organisation_id = v_org.id
      AND bi.batch_id = v_session.batch_id
      AND bi.instructor_profile_id = v_actor.id
      AND bi.status = 'active'
      AND bi.starts_on <= (v_now AT TIME ZONE v_org.timezone)::date
      AND (bi.ends_on IS NULL OR bi.ends_on >= (v_now AT TIME ZONE v_org.timezone)::date)
  ) THEN
    RAISE EXCEPTION 'You are not currently assigned to teach this section.' USING ERRCODE = '42501';
  END IF;

  IF v_session.status NOT IN ('scheduled', 'open') THEN
    RAISE EXCEPTION 'Attendance is not available because this class session is not open.' USING ERRCODE = '55000';
  END IF;
  IF v_now < v_session.starts_at - interval '15 minutes' THEN
    RAISE EXCEPTION 'The attendance window has not opened yet. You can check in 15 minutes before class.' USING ERRCODE = '55000';
  END IF;
  IF v_now > v_session.closeout_due_at THEN
    RAISE EXCEPTION 'The attendance window for this class has closed.' USING ERRCODE = '55000';
  END IF;

  IF p_delivery_mode = 'in_person' THEN
    IF p_latitude IS NULL OR p_longitude IS NULL
       OR p_latitude < -90 OR p_latitude > 90
       OR p_longitude < -180 OR p_longitude > 180 THEN
      RAISE EXCEPTION 'Your device did not provide a valid location. Enable location services and try again.' USING ERRCODE = '22023';
    END IF;
    IF p_accuracy_meters IS NULL OR p_accuracy_meters < 0 OR p_accuracy_meters > v_location.max_location_accuracy_meters THEN
      RAISE EXCEPTION 'Your location reading is not accurate enough. Move to an open area and try again.' USING ERRCODE = '22023';
    END IF;

    SELECT l.* INTO v_location
    FROM public.organisation_staff_attendance_locations l
    WHERE l.organisation_id = v_org.id
      AND l.is_active = true
    AND l.supports_staff_attendance = true
      AND l.latitude IS NOT NULL
      AND l.longitude IS NOT NULL
    ORDER BY 6371000 * 2 * pg_catalog.asin(pg_catalog.sqrt(least(1, greatest(0,
      pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude - l.latitude::double precision) / 2), 2)
      + pg_catalog.cos(pg_catalog.radians(l.latitude::double precision))
      * pg_catalog.cos(pg_catalog.radians(p_latitude))
      * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude - l.longitude::double precision) / 2), 2)
    ))))
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The institution has no active attendance geofence with verified coordinates.' USING ERRCODE = '55000';
    END IF;

    v_distance := 6371000 * 2 * pg_catalog.asin(pg_catalog.sqrt(least(1, greatest(0,
      pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude - v_location.latitude::double precision) / 2), 2)
      + pg_catalog.cos(pg_catalog.radians(v_location.latitude::double precision))
      * pg_catalog.cos(pg_catalog.radians(p_latitude))
      * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude - v_location.longitude::double precision) / 2), 2)
    ))));
    IF v_distance > v_location.radius_meters THEN
      RAISE EXCEPTION 'You are outside all active institution attendance areas. Move closer to an approved institution location and try again.' USING ERRCODE = '42501';
    END IF;
    v_method := 'gps_device';
  ELSE
    IF p_latitude IS NOT NULL OR p_longitude IS NOT NULL OR p_accuracy_meters IS NOT NULL THEN
      RAISE EXCEPTION 'Online attendance does not use GPS location.' USING ERRCODE = '22023';
    END IF;
    v_method := 'online_device';
  END IF;

  INSERT INTO public.staff_session_attendance_records(
    organisation_id, session_id, staff_profile_id, attendance_status, verification_method,
    checked_in_at, location_accuracy_meters, distance_from_institution_meters,
    allowed_radius_meters, attendance_location_id
  )
  VALUES (
    v_org.id,
    p_session_id,
    v_actor.id,
    CASE WHEN v_now > v_session.starts_at THEN 'late' ELSE 'present' END,
    v_method,
    v_now,
    CASE WHEN p_delivery_mode = 'in_person' THEN p_accuracy_meters ELSE NULL END,
    CASE WHEN p_delivery_mode = 'in_person' THEN pg_catalog.round(v_distance::numeric, 2) ELSE NULL END,
    CASE WHEN p_delivery_mode = 'in_person' THEN v_location.radius_meters ELSE NULL END,
    CASE WHEN p_delivery_mode = 'in_person' THEN v_location.id ELSE NULL END
  )
  ON CONFLICT (session_id, staff_profile_id) DO NOTHING
  RETURNING * INTO v_record;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You have already recorded attendance for this class session.' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.audit_logs(
    organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id,
    outcome, reason, metadata
  )
  VALUES (
    v_org.id, v_actor.id, 'instructor', 'staff_session_attendance.checked_in',
    'class_session', v_session.id, 'success',
    CASE WHEN p_delivery_mode = 'in_person'
      THEN 'Instructor completed registered-device and GPS verification for an assigned physical class.'
      ELSE 'Instructor completed registered-device verification for an assigned online class.'
    END,
    pg_catalog.jsonb_build_object(
      'method', v_method,
      'delivery_mode', p_delivery_mode,
      'attendance_status', v_record.attendance_status,
      'accuracy_meters', CASE WHEN p_delivery_mode = 'in_person' THEN p_accuracy_meters ELSE NULL END,
      'distance_meters', CASE WHEN p_delivery_mode = 'in_person' THEN pg_catalog.round(v_distance::numeric, 2) ELSE NULL END,
      'allowed_radius_meters', CASE WHEN p_delivery_mode = 'in_person' THEN v_location.radius_meters ELSE NULL END,
      'attendance_location_id', CASE WHEN p_delivery_mode = 'in_person' THEN v_location.id ELSE NULL END,
      'attendance_location_name', CASE WHEN p_delivery_mode = 'in_person' THEN v_location.name ELSE NULL END
    )
  );

  RETURN QUERY
  SELECT v_record.id, v_record.session_id, v_record.attendance_status, v_record.checked_in_at,
         v_record.verification_method, v_record.location_accuracy_meters,
         v_record.distance_from_institution_meters, v_record.allowed_radius_meters;
END;
$function$
;
