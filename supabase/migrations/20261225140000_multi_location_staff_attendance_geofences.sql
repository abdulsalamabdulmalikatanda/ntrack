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
DO $migration$
DECLARE
  v_definition text;
  v_old text := E'  select l.* into v_location from public.organisation_staff_attendance_locations l\n    where l.organisation_id=v_org.id and l.is_active=true;\n  if not found then raise exception ''The institution attendance location has not been configured. Contact the Super Admin.'' using errcode = ''55000''; end if;\n';
  v_new text := E'  select l.*, (6371000*2*pg_catalog.asin(pg_catalog.sqrt(least(1,greatest(0,\n      pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude-l.latitude::double precision)/2),2)\n      + pg_catalog.cos(pg_catalog.radians(l.latitude::double precision))*pg_catalog.cos(pg_catalog.radians(p_latitude))\n      * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude-l.longitude::double precision)/2),2)\n    ))))) as distance_meters\n    into v_location, v_distance\n    from public.organisation_staff_attendance_locations l\n    where l.organisation_id=v_org.id and l.is_active=true and l.latitude is not null and l.longitude is not null\n    order by distance_meters limit 1;\n  if not found then raise exception ''The institution has no active attendance geofence with verified coordinates.'' using errcode = ''55000''; end if;\n';
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'private.staff_self_check_in(double precision,double precision,numeric)'::regprocedure
  ) INTO v_definition;
  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected legacy staff geofence lookup was not found; refusing an uncertain replacement.';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  v_old := E'  v_a := pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude-v_location.latitude::double precision)/2),2)\n    + pg_catalog.cos(pg_catalog.radians(v_location.latitude::double precision))\n    * pg_catalog.cos(pg_catalog.radians(p_latitude))\n    * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude-v_location.longitude::double precision)/2),2);\n  v_distance := 6371000*2*pg_catalog.asin(pg_catalog.sqrt(least(1,greatest(0,v_a))));\n';
  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected legacy staff distance calculation was not found; refusing an uncertain replacement.';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, '');
  EXECUTE v_definition;
END;
$migration$;

-- Session-based check-in accepts the nearest matching active geofence.
DO $migration$
DECLARE
  v_definition text;
  v_old text := E'    SELECT l.* INTO v_location\n    FROM public.organisation_staff_attendance_locations l\n    WHERE l.organisation_id = v_org.id AND l.is_active = true;\n    IF NOT FOUND THEN\n      RAISE EXCEPTION ''The institution attendance location has not been configured. Contact the Super Admin.'' USING ERRCODE = ''55000'';\n    END IF;\n';
  v_new text := E'    SELECT candidate.location_row, candidate.distance_meters\n      INTO v_location, v_distance\n    FROM (\n      SELECT l AS location_row,\n        6371000 * 2 * pg_catalog.asin(pg_catalog.sqrt(least(1, greatest(0,\n          pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_latitude - l.latitude::double precision) / 2), 2)\n          + pg_catalog.cos(pg_catalog.radians(l.latitude::double precision))\n          * pg_catalog.cos(pg_catalog.radians(p_latitude))\n          * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_longitude - l.longitude::double precision) / 2), 2)\n        )))) AS distance_meters\n      FROM public.organisation_staff_attendance_locations l\n      WHERE l.organisation_id = v_org.id AND l.is_active = true\n        AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL\n    ) candidate\n    ORDER BY candidate.distance_meters\n    LIMIT 1;\n    IF NOT FOUND THEN\n      RAISE EXCEPTION ''The institution has no active attendance geofence with verified coordinates.'' USING ERRCODE = ''55000'';\n    END IF;\n';
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'private.staff_session_check_in(uuid,text,text,double precision,double precision,numeric)'::regprocedure
  ) INTO v_definition;
  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected session geofence lookup was not found; refusing an uncertain replacement.';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);

  v_old := E'    IF v_distance > v_location.radius_meters THEN\n      RAISE EXCEPTION ''You are outside the institution attendance area. Physical class attendance requires you to be on the institution premises.'' USING ERRCODE = ''42501'';\n    END IF;\n';
  v_new := E'    IF v_distance > v_location.radius_meters THEN\n      RAISE EXCEPTION ''You are outside all active institution attendance areas. Move closer to an approved institution location and try again.'' USING ERRCODE = ''42501'';\n    END IF;\n';
  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected session geofence radius check was not found; refusing an uncertain replacement.';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);

  v_old := E'    organisation_id, session_id, staff_profile_id, attendance_status, verification_method,\n    checked_in_at, location_accuracy_meters, distance_from_institution_meters, allowed_radius_meters\n';
  v_new := E'    organisation_id, session_id, staff_profile_id, attendance_status, verification_method,\n    checked_in_at, location_accuracy_meters, distance_from_institution_meters, allowed_radius_meters, attendance_location_id\n';
  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected session attendance insert columns were not found; refusing an uncertain replacement.';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);

  v_old := E'    CASE WHEN p_delivery_mode = ''in_person'' THEN v_location.radius_meters ELSE NULL END\n';
  v_new := E'    CASE WHEN p_delivery_mode = ''in_person'' THEN v_location.radius_meters ELSE NULL END,\n    CASE WHEN p_delivery_mode = ''in_person'' THEN v_location.id ELSE NULL END\n';
  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected session attendance insert values were not found; refusing an uncertain replacement.';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);

  v_old := E'      ''allowed_radius_meters'', CASE WHEN p_delivery_mode = ''in_person'' THEN v_location.radius_meters ELSE NULL END\n';
  v_new := E'      ''allowed_radius_meters'', CASE WHEN p_delivery_mode = ''in_person'' THEN v_location.radius_meters ELSE NULL END,\n      ''attendance_location_id'', CASE WHEN p_delivery_mode = ''in_person'' THEN v_location.id ELSE NULL END,\n      ''attendance_location_name'', CASE WHEN p_delivery_mode = ''in_person'' THEN v_location.name ELSE NULL END\n';
  IF pg_catalog.position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected session audit metadata was not found; refusing an uncertain replacement.';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);

  EXECUTE v_definition;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
