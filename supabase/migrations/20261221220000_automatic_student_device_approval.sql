-- Automatic student-device approval with a two-active-device limit.
-- New student installations are trusted automatically; previously revoked
-- installations still require an exceptional Super Admin reactivation review.

CREATE OR REPLACE FUNCTION private.set_new_device_approval_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  NEW.approval_status := 'approved';
  NEW.approved_at := pg_catalog.now();
  NEW.approved_by := NULL;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.register_current_device(
  p_installation_id_hash text,
  p_platform text,
  p_device_label text,
  p_app_version text
)
RETURNS TABLE(
  id uuid,
  platform text,
  device_label text,
  app_version text,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_device_id uuid;
  v_created_at timestamptz;
  v_last_seen_at timestamptz;
  v_revoked_at timestamptz;
  v_inserted boolean;
  v_active_device_count integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to register this device.' USING ERRCODE = '42501';
  END IF;
  IF p_installation_id_hash IS NULL OR p_installation_id_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'The device installation identifier is invalid.' USING ERRCODE = '22023';
  END IF;
  IF p_platform NOT IN ('web', 'android', 'ios') THEN
    RAISE EXCEPTION 'The device platform is invalid.' USING ERRCODE = '22023';
  END IF;
  IF p_device_label IS NULL OR pg_catalog.length(pg_catalog.btrim(p_device_label)) = 0 OR pg_catalog.length(p_device_label) > 100 THEN
    RAISE EXCEPTION 'The device label must contain between 1 and 100 characters.' USING ERRCODE = '22023';
  END IF;
  IF p_app_version IS NULL OR pg_catalog.length(p_app_version) = 0 OR pg_catalog.length(p_app_version) > 40 THEN
    RAISE EXCEPTION 'The app version is invalid.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_actor
  FROM public.profiles AS p
  WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
    AND p.role IN ('student', 'instructor', 'teacher', 'admin', 'super_admin');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active OnTells account is required to register a device.' USING ERRCODE = '42501';
  END IF;
  IF v_actor.organisation_id IS NULL THEN
    RAISE EXCEPTION 'Your account is not linked to an institution. Contact the institution administrator.' USING ERRCODE = '42501';
  END IF;

  -- Serialize registrations per student so simultaneous requests cannot exceed the limit.
  IF v_actor.role = 'student' THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor.id::text, 0));
    IF NOT EXISTS (
      SELECT 1 FROM public.device_registrations d
      WHERE d.profile_id = v_actor.id
        AND d.installation_id_hash = p_installation_id_hash
        AND d.revoked_at IS NULL
    ) THEN
      SELECT pg_catalog.count(*)::integer INTO v_active_device_count
      FROM public.device_registrations d
      WHERE d.profile_id = v_actor.id AND d.revoked_at IS NULL;
      IF v_active_device_count >= 2 THEN
        RAISE EXCEPTION 'You have reached the limit of 2 active devices. Revoke an old device from My Devices before registering another.' USING ERRCODE = '54000';
      END IF;
    END IF;
  END IF;

  INSERT INTO public.device_registrations AS existing (
    profile_id, installation_id_hash, platform, device_label, app_version, last_seen_at
  ) VALUES (
    v_actor.id, p_installation_id_hash, p_platform, pg_catalog.btrim(p_device_label), p_app_version, pg_catalog.now()
  )
  ON CONFLICT (profile_id, installation_id_hash)
  DO UPDATE SET platform = EXCLUDED.platform, device_label = EXCLUDED.device_label,
    app_version = EXCLUDED.app_version, last_seen_at = pg_catalog.now()
  WHERE existing.revoked_at IS NULL
  RETURNING existing.id, existing.created_at, existing.last_seen_at, (xmax = '0'::xid), existing.revoked_at
  INTO v_device_id, v_created_at, v_last_seen_at, v_inserted, v_revoked_at;

  IF v_device_id IS NULL THEN
    RAISE EXCEPTION 'This device registration was revoked. Contact your institution administrator for assistance.' USING ERRCODE = '42501';
  END IF;

  IF v_inserted THEN
    INSERT INTO public.audit_logs (
      organisation_id, actor_profile_id, actor_role, action, entity_type,
      entity_id, outcome, reason, metadata
    ) VALUES (
      v_actor.organisation_id, v_actor.id, v_actor.role, 'device.register',
      'device', v_device_id, 'success', 'User registered a device for their OnTells account',
      pg_catalog.jsonb_build_object('platform', p_platform, 'device_label', pg_catalog.btrim(p_device_label),
        'approval_mode', 'automatic')
    );
  END IF;

  RETURN QUERY SELECT v_device_id, p_platform, pg_catalog.btrim(p_device_label),
    p_app_version, v_last_seen_at, v_revoked_at, v_created_at;
END;
$$;

CREATE OR REPLACE FUNCTION private.assert_current_device_approved(p_installation_id_hash text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF p_installation_id_hash IS NULL OR p_installation_id_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'This device is not registered. Refresh the app and register this device.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_registrations d
    WHERE d.profile_id = (SELECT auth.uid())
      AND d.installation_id_hash = p_installation_id_hash
      AND d.revoked_at IS NULL
      AND d.approval_status = 'approved'
  ) THEN
    RAISE EXCEPTION 'This device is not active or has a pending reactivation review. You cannot check in from this device yet.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.request_device_reactivation(
  p_installation_id_hash text,
  p_platform text,
  p_device_label text,
  p_app_version text
)
RETURNS TABLE(device_id uuid, approval_status text, revoked_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_device public.device_registrations%ROWTYPE;
  v_active_device_count integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to request device review.' USING ERRCODE = '42501';
  END IF;
  IF p_installation_id_hash IS NULL OR p_installation_id_hash !~ '^[0-9a-f]{64}$'
     OR p_platform NOT IN ('web', 'android', 'ios')
     OR p_device_label IS NULL OR pg_catalog.length(pg_catalog.btrim(p_device_label)) NOT BETWEEN 1 AND 100
     OR p_app_version IS NULL OR pg_catalog.length(p_app_version) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'The device details are invalid.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_actor FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
    AND p.approval_status = 'approved' AND p.role = 'student'
    AND p.organisation_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active, approved student can request review of a revoked device.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor.id::text, 0));

  SELECT d.* INTO v_device FROM public.device_registrations d
  WHERE d.profile_id = v_actor.id AND d.installation_id_hash = p_installation_id_hash
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No previous registration was found for this installation. Use Register this device instead.' USING ERRCODE = 'P0002';
  END IF;
  IF v_device.revoked_at IS NULL THEN
    IF v_device.approval_status = 'pending' THEN
      RETURN QUERY SELECT v_device.id, v_device.approval_status, v_device.revoked_at, v_device.created_at;
      RETURN;
    END IF;
    RAISE EXCEPTION 'This device is not revoked and does not need reactivation.' USING ERRCODE = '55000';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_active_device_count
  FROM public.device_registrations d
  WHERE d.profile_id = v_actor.id AND d.revoked_at IS NULL;
  IF v_active_device_count >= 2 THEN
    RAISE EXCEPTION 'You already have 2 active devices. Revoke one before requesting reactivation.' USING ERRCODE = '54000';
  END IF;

  UPDATE public.device_registrations
  SET revoked_at = NULL, approval_status = 'pending', approved_at = NULL, approved_by = NULL,
      platform = p_platform, device_label = pg_catalog.btrim(p_device_label),
      app_version = p_app_version, last_seen_at = pg_catalog.now()
  WHERE id = v_device.id RETURNING * INTO v_device;

  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action, entity_type,
    entity_id, outcome, reason, metadata
  ) VALUES (
    v_actor.organisation_id, v_actor.id, v_actor.role, 'device.reactivation_requested',
    'device', v_device.id, 'success',
    'Student requested Super Admin review of a previously revoked device',
    pg_catalog.jsonb_build_object('platform', p_platform, 'device_label', pg_catalog.btrim(p_device_label))
  );
  RETURN QUERY SELECT v_device.id, v_device.approval_status, v_device.revoked_at, v_device.created_at;
END;
$$;
