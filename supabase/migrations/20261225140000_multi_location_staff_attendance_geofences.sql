-- Multi-location physical attendance geofences for nTells.
-- Existing locations are preserved; the former one-row-per-organisation key becomes a location key.

ALTER TABLE public.organisation_staff_attendance_locations
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS google_maps_place_id text;

UPDATE public.organisation_staff_attendance_locations
SET id = COALESCE(id, gen_random_uuid()),
    name = COALESCE(NULLIF(name, ''), 'Main Office');

ALTER TABLE public.organisation_staff_attendance_locations
  ALTER COLUMN id SET NOT NULL,
  ALTER COLUMN name SET DEFAULT 'Main Office',
  ALTER COLUMN name SET NOT NULL,
  ALTER COLUMN latitude DROP NOT NULL,
  ALTER COLUMN longitude DROP NOT NULL;

ALTER TABLE public.organisation_staff_attendance_locations
  DROP CONSTRAINT IF EXISTS organisation_staff_attendance_locations_pkey,
  ADD CONSTRAINT organisation_staff_attendance_locations_pkey PRIMARY KEY (id),
  ADD CONSTRAINT organisation_staff_attendance_locations_coordinate_pair_check
    CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL));

CREATE INDEX IF NOT EXISTS organisation_staff_attendance_locations_org_active_idx
  ON public.organisation_staff_attendance_locations (organisation_id, is_active);

CREATE UNIQUE INDEX IF NOT EXISTS organisation_staff_attendance_locations_org_name_uidx
  ON public.organisation_staff_attendance_locations (organisation_id, lower(name));

ALTER TABLE public.staff_session_attendance_records
  ADD COLUMN IF NOT EXISTS attendance_location_id uuid
  REFERENCES public.organisation_staff_attendance_locations(id) ON DELETE SET NULL;

-- Register the confirmed main-office identity. Coordinates intentionally remain
-- NULL and the geofence remains inactive until measured at the actual building.
INSERT INTO public.organisation_staff_attendance_locations
  (organisation_id, name, address, google_maps_place_id, latitude, longitude, radius_meters, is_active)
SELECT o.id,
       'Main Office',
       '1 Coker Road, Orile-Iganmu, Surulere, Lagos 101283, Nigeria',
       'ChIJm3ZJqZyNOxARlmLS1YVZti8',
       NULL,
       NULL,
       100,
       false
FROM public.organisations o
WHERE NOT EXISTS (
  SELECT 1
  FROM public.organisation_staff_attendance_locations l
  WHERE l.organisation_id = o.id
    AND lower(l.name) = lower('Main Office')
);

-- Only secure RPCs may read or modify geofence records.
REVOKE ALL ON TABLE public.organisation_staff_attendance_locations FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_organisation_staff_attendance_locations()
RETURNS TABLE (
  id uuid,
  name text,
  address text,
  google_maps_place_id text,
  latitude numeric,
  longitude numeric,
  radius_meters smallint,
  is_active boolean,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.role = 'super_admin'
    AND p.organisation_id IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active, approved Super Admin can manage institution attendance locations.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT l.id, l.name, l.address, l.google_maps_place_id,
         l.latitude, l.longitude, l.radius_meters, l.is_active, l.updated_at
  FROM public.organisation_staff_attendance_locations l
  WHERE l.organisation_id = v_actor.organisation_id
  ORDER BY lower(l.name), l.created_at;
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_organisation_staff_attendance_location(
  p_location_id uuid,
  p_name text,
  p_address text,
  p_google_maps_place_id text,
  p_latitude numeric,
  p_longitude numeric,
  p_radius_meters smallint,
  p_is_active boolean
)
RETURNS TABLE (
  id uuid,
  name text,
  address text,
  google_maps_place_id text,
  latitude numeric,
  longitude numeric,
  radius_meters smallint,
  is_active boolean,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_location public.organisation_staff_attendance_locations%ROWTYPE;
  v_action text;
BEGIN
  SELECT p.* INTO v_actor
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.role = 'super_admin'
    AND p.organisation_id IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active, approved Super Admin can manage institution attendance locations.'
      USING ERRCODE = '42501';
  END IF;

  IF p_name IS NULL OR pg_catalog.length(pg_catalog.btrim(p_name)) = 0
     OR pg_catalog.length(p_name) > 100 THEN
    RAISE EXCEPTION 'Enter a location name of 1 to 100 characters.' USING ERRCODE = '22023';
  END IF;

  IF p_address IS NULL OR pg_catalog.length(pg_catalog.btrim(p_address)) = 0
     OR pg_catalog.length(p_address) > 250 THEN
    RAISE EXCEPTION 'Enter the location address.' USING ERRCODE = '22023';
  END IF;

  IF (p_latitude IS NULL) <> (p_longitude IS NULL) THEN
    RAISE EXCEPTION 'Enter both latitude and longitude, or leave both blank.' USING ERRCODE = '22023';
  END IF;

  IF p_is_active AND (p_latitude IS NULL OR p_longitude IS NULL) THEN
    RAISE EXCEPTION 'A location needs verified latitude and longitude before its geofence can be activated.'
      USING ERRCODE = '22023';
  END IF;

  IF p_latitude IS NOT NULL AND (p_latitude < -90 OR p_latitude > 90) THEN
    RAISE EXCEPTION 'Latitude must be between -90 and 90.' USING ERRCODE = '22023';
  END IF;

  IF p_longitude IS NOT NULL AND (p_longitude < -180 OR p_longitude > 180) THEN
    RAISE EXCEPTION 'Longitude must be between -180 and 180.' USING ERRCODE = '22023';
  END IF;

  IF p_radius_meters IS NULL OR p_radius_meters < 50 OR p_radius_meters > 500 THEN
    RAISE EXCEPTION 'The attendance radius must be between 50 and 500 metres.' USING ERRCODE = '22023';
  END IF;

  IF p_location_id IS NULL THEN
    INSERT INTO public.organisation_staff_attendance_locations
      (organisation_id, name, address, google_maps_place_id, latitude, longitude,
       radius_meters, is_active, updated_by)
    VALUES
      (v_actor.organisation_id, pg_catalog.btrim(p_name), pg_catalog.btrim(p_address),
       NULLIF(pg_catalog.btrim(COALESCE(p_google_maps_place_id, '')), ''),
       p_latitude, p_longitude, p_radius_meters, p_is_active, v_actor.id)
    RETURNING * INTO v_location;
    v_action := 'organisation.attendance_location_created';
  ELSE
    UPDATE public.organisation_staff_attendance_locations l
    SET name = pg_catalog.btrim(p_name),
        address = pg_catalog.btrim(p_address),
        google_maps_place_id = NULLIF(pg_catalog.btrim(COALESCE(p_google_maps_place_id, '')), ''),
        latitude = p_latitude,
        longitude = p_longitude,
        radius_meters = p_radius_meters,
        is_active = p_is_active,
        updated_by = v_actor.id,
        updated_at = pg_catalog.now()
    WHERE l.id = p_location_id
      AND l.organisation_id = v_actor.organisation_id
    RETURNING * INTO v_location;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The selected attendance location was not found in your institution.'
        USING ERRCODE = 'P0002';
    END IF;

    v_action := CASE WHEN p_is_active
      THEN 'organisation.attendance_location_updated'
      ELSE 'organisation.attendance_location_deactivated'
    END;
  END IF;

  INSERT INTO public.audit_logs
    (organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id,
     outcome, reason, metadata)
  VALUES
    (v_actor.organisation_id, v_actor.id, 'super_admin', v_action,
     'attendance_location', v_location.id, 'success',
     'Super Admin updated an institution physical attendance location.',
     pg_catalog.jsonb_build_object(
       'location_name', v_location.name,
       'address', v_location.address,
       'latitude_configured', v_location.latitude IS NOT NULL,
       'radius_meters', v_location.radius_meters,
       'is_active', v_location.is_active
     ));

  RETURN QUERY
  SELECT v_location.id, v_location.name, v_location.address, v_location.google_maps_place_id,
         v_location.latitude, v_location.longitude, v_location.radius_meters,
         v_location.is_active, v_location.updated_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_organisation_staff_attendance_locations() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_organisation_staff_attendance_location(uuid,text,text,text,numeric,numeric,smallint,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_organisation_staff_attendance_locations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_organisation_staff_attendance_location(uuid,text,text,text,numeric,numeric,smallint,boolean) TO authenticated;

-- Preserve the older single-location RPC contract for any legacy client.
CREATE OR REPLACE FUNCTION private.get_organisation_staff_attendance_location_settings()
RETURNS TABLE(latitude numeric, longitude numeric, radius_meters smallint, is_active boolean, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_actor public.profiles%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
    AND p.approval_status = 'approved' AND p.role = 'super_admin'
    AND p.organisation_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active, approved Super Admin can view institution attendance locations.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT l.latitude, l.longitude, l.radius_meters, l.is_active, l.updated_at
  FROM public.organisation_staff_attendance_locations l
  WHERE l.organisation_id = v_actor.organisation_id
  ORDER BY CASE WHEN lower(l.name) = 'main office' THEN 0 ELSE 1 END, l.created_at
  LIMIT 1;
END;
$function$;

CREATE OR REPLACE FUNCTION private.update_organisation_staff_attendance_location_settings(
  p_latitude numeric, p_longitude numeric, p_radius_meters smallint
)
RETURNS TABLE(latitude numeric, longitude numeric, radius_meters smallint, is_active boolean, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_location public.organisation_staff_attendance_locations%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
    AND p.approval_status = 'approved' AND p.role = 'super_admin'
    AND p.organisation_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active, approved Super Admin can configure institution attendance locations.' USING ERRCODE = '42501';
  END IF;
  IF p_latitude IS NULL OR p_latitude < -90 OR p_latitude > 90
     OR p_longitude IS NULL OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'Provide a valid institution latitude and longitude.' USING ERRCODE = '22023';
  END IF;
  IF p_radius_meters IS NULL OR p_radius_meters < 50 OR p_radius_meters > 500 THEN
    RAISE EXCEPTION 'The attendance radius must be between 50 and 500 metres.' USING ERRCODE = '22023';
  END IF;

  SELECT l.* INTO v_location
  FROM public.organisation_staff_attendance_locations l
  WHERE l.organisation_id = v_actor.organisation_id AND lower(l.name) = 'main office'
  ORDER BY l.created_at LIMIT 1;

  IF FOUND THEN
    UPDATE public.organisation_staff_attendance_locations l
    SET latitude = p_latitude, longitude = p_longitude, radius_meters = p_radius_meters,
        is_active = true, updated_by = v_actor.id, updated_at = pg_catalog.now()
    WHERE l.id = v_location.id
    RETURNING * INTO v_location;
  ELSE
    INSERT INTO public.organisation_staff_attendance_locations
      (organisation_id, name, address, latitude, longitude, radius_meters, is_active, updated_by)
    VALUES
      (v_actor.organisation_id, 'Main Office', 'Institution main office', p_latitude,
       p_longitude, p_radius_meters, true, v_actor.id)
    RETURNING * INTO v_location;
  END IF;

  INSERT INTO public.audit_logs
    (organisation_id, actor_profile_id, actor_role, action, entity_type, entity_id,
     outcome, reason, metadata)
  VALUES
    (v_actor.organisation_id, v_actor.id, 'super_admin',
     'organisation.attendance_location_updated', 'attendance_location', v_location.id,
     'success', 'Legacy geofence settings RPC updated the Main Office location.',
     pg_catalog.jsonb_build_object('radius_meters', v_location.radius_meters, 'is_active', true));

  RETURN QUERY SELECT v_location.latitude, v_location.longitude, v_location.radius_meters,
                      v_location.is_active, v_location.updated_at;
END;
$function$;

-- Instructor status remains compatible with the older daily attendance screen.
CREATE OR REPLACE FUNCTION private.get_my_staff_attendance_status()
RETURNS TABLE(attendance_date date, timezone text, location_configured boolean, radius_meters smallint, check_in_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_actor public.profiles%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
    AND p.approval_status = 'approved' AND p.role = 'instructor'
    AND p.organisation_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active, approved Instructor account is required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT (pg_catalog.now() AT TIME ZONE o.timezone)::date,
         o.timezone,
         EXISTS (
           SELECT 1 FROM public.organisation_staff_attendance_locations l
           WHERE l.organisation_id = o.id AND l.is_active = true
             AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL
         ),
         (SELECT min(l.radius_meters)::smallint
          FROM public.organisation_staff_attendance_locations l
          WHERE l.organisation_id = o.id AND l.is_active = true
            AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL),
         r.check_in_at
  FROM public.organisations o
  LEFT JOIN public.staff_attendance_records r
    ON r.organisation_id = o.id AND r.staff_profile_id = v_actor.id
   AND r.attendance_date = (pg_catalog.now() AT TIME ZONE o.timezone)::date
  WHERE o.id = v_actor.organisation_id AND o.is_active = true;
END;
$function$;


-- Legacy daily check-in accepts any active geofence, not only one arbitrary row.
CREATE OR REPLACE FUNCTION private.staff_self_check_in(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters numeric
)
RETURNS TABLE(
  attendance_record_id uuid,
  attendance_date date,
  check_in_at timestamptz,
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
  IF p_accuracy_meters IS NULL OR p_accuracy_meters < 0 OR p_accuracy_meters > 150 THEN
    RAISE EXCEPTION 'Your location reading is not accurate enough. Move to an open area and try again.' USING ERRCODE = '22023';
  END IF;

  SELECT l.* INTO v_location
  FROM public.organisation_staff_attendance_locations l
  WHERE l.organisation_id = v_org.id
    AND l.is_active = true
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
$function$;

-- Session-based check-in accepts the nearest matching active geofence.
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
    IF p_accuracy_meters IS NULL OR p_accuracy_meters < 0 OR p_accuracy_meters > 150 THEN
      RAISE EXCEPTION 'Your location reading is not accurate enough. Move to an open area and try again.' USING ERRCODE = '22023';
    END IF;

    SELECT l.* INTO v_location
    FROM public.organisation_staff_attendance_locations l
    WHERE l.organisation_id = v_org.id
      AND l.is_active = true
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
$function$;

NOTIFY pgrst, 'reload schema';
