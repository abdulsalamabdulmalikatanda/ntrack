-- Instructor session attendance without administrator-issued codes or biometric checks.
-- Physical: authenticated instructor + approved registered device + GPS geofence.
-- Online: authenticated instructor + approved registered device + published timetable session.
-- Hybrid timetable sessions require the instructor to choose the actual delivery mode.

ALTER TABLE public.staff_session_attendance_records
  ALTER COLUMN location_accuracy_meters DROP NOT NULL,
  ALTER COLUMN distance_from_institution_meters DROP NOT NULL,
  ALTER COLUMN allowed_radius_meters DROP NOT NULL;

ALTER TABLE public.staff_session_attendance_records
  DROP CONSTRAINT IF EXISTS staff_session_attendance_records_verification_method_check,
  DROP CONSTRAINT IF EXISTS staff_session_attendance_records_location_accuracy_meters_check,
  DROP CONSTRAINT IF EXISTS staff_session_attendance_records_allowed_radius_meters_check,
  DROP CONSTRAINT IF EXISTS staff_session_attendance_rec_distance_from_institution_me_check;

ALTER TABLE public.staff_session_attendance_records
  ADD CONSTRAINT staff_session_attendance_records_verification_method_check
    CHECK (verification_method IN ('gps', 'gps_device', 'online_device')),
  ADD CONSTRAINT staff_session_attendance_records_location_accuracy_meters_check
    CHECK (location_accuracy_meters IS NULL OR (location_accuracy_meters >= 0 AND location_accuracy_meters <= 150)),
  ADD CONSTRAINT staff_session_attendance_records_allowed_radius_meters_check
    CHECK (allowed_radius_meters IS NULL OR (allowed_radius_meters >= 50 AND allowed_radius_meters <= 500)),
  ADD CONSTRAINT staff_session_attendance_records_distance_check
    CHECK (distance_from_institution_meters IS NULL OR distance_from_institution_meters >= 0),
  ADD CONSTRAINT staff_session_attendance_records_verification_data_check
    CHECK (
      (verification_method IN ('gps', 'gps_device')
        AND location_accuracy_meters IS NOT NULL
        AND distance_from_institution_meters IS NOT NULL
        AND allowed_radius_meters IS NOT NULL)
      OR
      (verification_method = 'online_device'
        AND location_accuracy_meters IS NULL
        AND distance_from_institution_meters IS NULL
        AND allowed_radius_meters IS NULL)
    );

CREATE OR REPLACE FUNCTION private.staff_session_check_in(
  p_session_id uuid,
  p_delivery_mode text,
  p_installation_id_hash text,
  p_latitude double precision DEFAULT NULL,
  p_longitude double precision DEFAULT NULL,
  p_accuracy_meters numeric DEFAULT NULL
)
RETURNS TABLE(
  attendance_record_id uuid,
  session_id uuid,
  attendance_status text,
  checked_in_at timestamptz,
  verification_method text,
  location_accuracy_meters numeric,
  distance_from_institution_meters numeric,
  allowed_radius_meters smallint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_org public.organisations%ROWTYPE;
  v_location public.organisation_staff_attendance_locations%ROWTYPE;
  v_session public.batch_sessions%ROWTYPE;
  v_timetable_mode text;
  v_timetable_status text;
  v_assigned_instructor uuid;
  v_a double precision;
  v_distance double precision;
  v_record public.staff_session_attendance_records%ROWTYPE;
  v_now timestamptz := pg_catalog.now();
  v_method text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to check in.' USING ERRCODE = '28000';
  END IF;
  IF p_delivery_mode IS NULL OR p_delivery_mode NOT IN ('in_person', 'online') THEN
    RAISE EXCEPTION 'Choose physical or online attendance for this class session.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_actor
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
    AND p.approval_status = 'approved' AND p.role = 'instructor'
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

  SELECT bt.delivery_mode, bt.status, bt.instructor_profile_id
    INTO v_timetable_mode, v_timetable_status, v_assigned_instructor
  FROM public.batch_timetables bt
  WHERE bt.id = v_session.timetable_id AND bt.organisation_id = v_org.id;
  IF v_timetable_status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'Attendance is available only for published timetable sessions.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    (p_delivery_mode = 'in_person' AND v_timetable_mode IN ('in_person', 'hybrid'))
    OR (p_delivery_mode = 'online' AND v_timetable_mode IN ('online', 'hybrid'))
  ) THEN
    RAISE EXCEPTION 'The selected attendance mode does not match this timetable.' USING ERRCODE = '22023';
  END IF;

  IF v_assigned_instructor IS NOT NULL AND v_assigned_instructor <> v_actor.id THEN
    RAISE EXCEPTION 'This timetable session is assigned to another instructor.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.batch_instructors bi
    WHERE bi.organisation_id = v_org.id AND bi.batch_id = v_session.batch_id
      AND bi.instructor_profile_id = v_actor.id AND bi.status = 'active'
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
    SELECT l.* INTO v_location
    FROM public.organisation_staff_attendance_locations l
    WHERE l.organisation_id = v_org.id AND l.is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The institution attendance location has not been configured. Contact the Super Admin.' USING ERRCODE = '55000';
    END IF;
    IF p_latitude IS NULL OR p_longitude IS NULL
      OR p_latitude < -90 OR p_latitude > 90
      OR p_longitude < -180 OR p_longitude > 180 THEN
      RAISE EXCEPTION 'Your device did not provide a valid location. Enable location services and try again.' USING ERRCODE = '22023';
    END IF;
    IF p_accuracy_meters IS NULL OR p_accuracy_meters < 0 OR p_accuracy_meters > 150 THEN
      RAISE EXCEPTION 'Your location reading is not accurate enough. Move to an open area and try again.' USING ERRCODE = '22023';
    END IF;

    v_a :=
      pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude - v_location.latitude::double precision) / 2), 2)
      + pg_catalog.cos(pg_catalog.radians(v_location.latitude::double precision))
      * pg_catalog.cos(pg_catalog.radians(p_latitude))
      * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude - v_location.longitude::double precision) / 2), 2);
    v_distance := 6371000 * 2 * pg_catalog.asin(pg_catalog.sqrt(least(1, greatest(0, v_a))));
    IF v_distance > v_location.radius_meters THEN
      RAISE EXCEPTION 'You are outside the institution attendance area. Physical class attendance requires you to be on the institution premises.' USING ERRCODE = '42501';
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
    checked_in_at, location_accuracy_meters, distance_from_institution_meters, allowed_radius_meters
  )
  VALUES (
    v_org.id, p_session_id, v_actor.id,
    CASE WHEN v_now > v_session.starts_at THEN 'late' ELSE 'present' END,
    v_method, v_now,
    CASE WHEN p_delivery_mode = 'in_person' THEN p_accuracy_meters ELSE NULL END,
    CASE WHEN p_delivery_mode = 'in_person' THEN pg_catalog.round(v_distance::numeric, 2) ELSE NULL END,
    CASE WHEN p_delivery_mode = 'in_person' THEN v_location.radius_meters ELSE NULL END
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
      'allowed_radius_meters', CASE WHEN p_delivery_mode = 'in_person' THEN v_location.radius_meters ELSE NULL END
    )
  );

  RETURN QUERY SELECT v_record.id, v_record.session_id, v_record.attendance_status,
    v_record.checked_in_at, v_record.verification_method, v_record.location_accuracy_meters,
    v_record.distance_from_institution_meters, v_record.allowed_radius_meters;
END;
$function$;

CREATE OR REPLACE FUNCTION public.staff_session_check_in(
  p_session_id uuid,
  p_delivery_mode text,
  p_installation_id_hash text,
  p_latitude double precision DEFAULT NULL,
  p_longitude double precision DEFAULT NULL,
  p_accuracy_meters numeric DEFAULT NULL
)
RETURNS TABLE(
  attendance_record_id uuid,
  session_id uuid,
  attendance_status text,
  checked_in_at timestamptz,
  verification_method text,
  location_accuracy_meters numeric,
  distance_from_institution_meters numeric,
  allowed_radius_meters smallint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF p_delivery_mode IS NULL OR p_delivery_mode NOT IN ('in_person', 'online') THEN
    RAISE EXCEPTION 'Choose physical or online attendance for this class session.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY SELECT * FROM private.staff_session_check_in(
    p_session_id, p_delivery_mode, p_installation_id_hash,
    p_latitude, p_longitude, p_accuracy_meters
  );
END;
$function$;

REVOKE ALL ON FUNCTION private.staff_session_check_in(uuid, text, text, double precision, double precision, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_session_check_in(uuid, text, text, double precision, double precision, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_session_check_in(uuid, text, text, double precision, double precision, numeric) TO authenticated;
