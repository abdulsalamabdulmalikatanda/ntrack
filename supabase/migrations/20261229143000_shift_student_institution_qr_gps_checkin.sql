-- Shift-based student check-in using the permanent institution QR and device GPS.
CREATE OR REPLACE FUNCTION private.student_check_in_with_institution_qr(
  p_organisation_slug text, p_shift_id uuid, p_installation_id_hash text,
  p_latitude numeric, p_longitude numeric, p_location_accuracy_meters numeric
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor public.profiles%ROWTYPE;
  v_org public.organisations%ROWTYPE;
  v_shift public.training_shifts%ROWTYPE;
  v_location record;
  v_record_id uuid;
  v_now timestamptz := pg_catalog.now();
  v_attendance_date date;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Please sign in before checking in.' USING ERRCODE='28000'; END IF;
  PERFORM private.assert_current_device_approved(p_installation_id_hash);
  IF p_organisation_slug IS NULL OR pg_catalog.btrim(p_organisation_slug)='' THEN RAISE EXCEPTION 'The institution QR is invalid.' USING ERRCODE='22023'; END IF;
  IF p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90 OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Turn on location permission and try again.' USING ERRCODE='22023';
  END IF;
  IF p_location_accuracy_meters IS NULL OR p_location_accuracy_meters<0 OR p_location_accuracy_meters>500 THEN
    RAISE EXCEPTION 'Your GPS signal is too weak. Enable precise location and try again.' USING ERRCODE='22023';
  END IF;
  SELECT p.* INTO v_actor FROM public.profiles p
  WHERE p.id=v_actor_id AND p.role='student' AND p.is_active=true
    AND p.approval_status='approved' AND p.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'An active, approved student account is required.' USING ERRCODE='42501'; END IF;
  SELECT o.* INTO v_org FROM public.organisations o
  WHERE o.slug=pg_catalog.btrim(p_organisation_slug) AND o.id=v_actor.organisation_id AND o.is_active=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'This QR code does not match your institution.' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.student_profiles sp WHERE sp.profile_id=v_actor_id AND sp.organisation_id=v_org.id AND sp.status='active') THEN
    RAISE EXCEPTION 'Your student profile is not active.' USING ERRCODE='42501';
  END IF;
  SELECT s.* INTO v_shift FROM public.training_shifts s
  WHERE s.id=p_shift_id AND s.organisation_id=v_org.id AND s.is_active=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'The selected shift is not available.' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.student_shift_assignments a
    WHERE a.organisation_id=v_org.id AND a.student_profile_id=v_actor_id
      AND a.shift_id=p_shift_id AND a.ended_at IS NULL) THEN
    RAISE EXCEPTION 'You are not assigned to this shift. Contact the institution administrator.' USING ERRCODE='42501';
  END IF;
  SELECT l.id,l.radius_meters,l.max_location_accuracy_meters,
    (6371000*2*pg_catalog.asin(pg_catalog.sqrt(
      pg_catalog.power(pg_catalog.sin(pg_catalog.radians((p_latitude-l.latitude)/2)),2)
      +pg_catalog.cos(pg_catalog.radians(l.latitude))*pg_catalog.cos(pg_catalog.radians(p_latitude))
      *pg_catalog.power(pg_catalog.sin(pg_catalog.radians((p_longitude-l.longitude)/2)),2)
    )))::numeric AS distance_meters
  INTO v_location
  FROM public.organisation_staff_attendance_locations l
  WHERE l.organisation_id=v_org.id AND l.is_active=true AND l.supports_student_attendance=true
    AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL
  ORDER BY distance_meters ASC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active student attendance location is configured.' USING ERRCODE='55000'; END IF;
  IF p_location_accuracy_meters>v_location.max_location_accuracy_meters THEN
    RAISE EXCEPTION 'GPS accuracy is not sufficient. Enable precise location and try again.' USING ERRCODE='22023';
  END IF;
  IF v_location.distance_meters>v_location.radius_meters THEN
    RAISE EXCEPTION 'You are outside the approved institution attendance area.' USING ERRCODE='42501';
  END IF;
  v_attendance_date := (v_now AT TIME ZONE v_org.timezone)::date;
  INSERT INTO public.shift_attendance_records (
    organisation_id,student_profile_id,shift_id,attendance_date,attendance_status,
    check_in_at,check_in_method,device_registration_id,attendance_location_id,
    latitude,longitude,location_accuracy_meters,distance_from_location_meters,allowed_radius_meters
  )
  SELECT v_org.id,v_actor_id,p_shift_id,v_attendance_date,'present',v_now,'institution_qr',d.id,
    v_location.id,p_latitude,p_longitude,p_location_accuracy_meters,v_location.distance_meters,v_location.radius_meters
  FROM public.device_registrations d
  WHERE d.profile_id=v_actor_id AND d.installation_id_hash=p_installation_id_hash
    AND d.revoked_at IS NULL AND d.approval_status='approved'
  ON CONFLICT (organisation_id,student_profile_id,shift_id,attendance_date) DO NOTHING
  RETURNING id INTO v_record_id;
  IF v_record_id IS NULL THEN RAISE EXCEPTION 'Your attendance for this shift has already been recorded today.' USING ERRCODE='23505'; END IF;
  INSERT INTO public.shift_attendance_audit_logs (
    organisation_id,attendance_record_id,student_profile_id,shift_id,actor_profile_id,
    actor_role,action,method,new_status,metadata
  ) VALUES (v_org.id,v_record_id,v_actor_id,p_shift_id,v_actor_id,'student','check_in','institution_qr','present',
    pg_catalog.jsonb_build_object('location_id',v_location.id,'distance_meters',v_location.distance_meters,
      'accuracy_meters',p_location_accuracy_meters,'allowed_radius_meters',v_location.radius_meters));
  RETURN v_record_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.student_check_in_with_institution_qr(
  p_organisation_slug text,p_shift_id uuid,p_installation_id_hash text,
  p_latitude numeric,p_longitude numeric,p_location_accuracy_meters numeric
) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT private.student_check_in_with_institution_qr(
    p_organisation_slug,p_shift_id,p_installation_id_hash,p_latitude,p_longitude,p_location_accuracy_meters
  );
$function$;
REVOKE ALL ON FUNCTION public.student_check_in_with_institution_qr(text,uuid,text,numeric,numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.student_check_in_with_institution_qr(text,uuid,text,numeric,numeric,numeric) TO authenticated;
