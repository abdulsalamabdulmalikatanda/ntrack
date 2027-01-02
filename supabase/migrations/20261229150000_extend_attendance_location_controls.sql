-- Source for migration extend_attendance_location_controls.
DROP FUNCTION IF EXISTS public.list_organisation_staff_attendance_locations();

CREATE OR REPLACE FUNCTION public.list_organisation_staff_attendance_locations()
 RETURNS TABLE(id uuid, name text, address text, google_maps_place_id text, latitude numeric, longitude numeric, radius_meters smallint, is_active boolean, supports_student_attendance boolean, supports_staff_attendance boolean, max_location_accuracy_meters smallint, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor public.profiles%ROWTYPE;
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
         l.latitude, l.longitude, l.radius_meters, l.is_active,
         l.supports_student_attendance, l.supports_staff_attendance,
         l.max_location_accuracy_meters, l.updated_at
  FROM public.organisation_staff_attendance_locations l
  WHERE l.organisation_id = v_actor.organisation_id
  ORDER BY lower(l.name), l.created_at;
END;
$function$


CREATE OR REPLACE FUNCTION public.save_organisation_staff_attendance_location(p_location_id uuid, p_name text, p_address text, p_google_maps_place_id text, p_latitude numeric, p_longitude numeric, p_radius_meters smallint, p_is_active boolean)
 RETURNS TABLE(id uuid, name text, address text, google_maps_place_id text, latitude numeric, longitude numeric, radius_meters smallint, is_active boolean, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
$function$


REVOKE ALL ON FUNCTION public.list_organisation_staff_attendance_locations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_organisation_staff_attendance_locations() TO authenticated;
REVOKE ALL ON FUNCTION public.save_organisation_staff_attendance_location(uuid,text,text,text,numeric,numeric,smallint,boolean,boolean,boolean,smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_organisation_staff_attendance_location(uuid,text,text,text,numeric,numeric,smallint,boolean,boolean,boolean,smallint) TO authenticated;
