-- Authenticated self-service device registration and private device listing.
-- Device identifiers are generated per browser/app installation and are SHA-256 hashed client-side.

CREATE OR REPLACE FUNCTION private.register_current_device(
  p_installation_id_hash text,
  p_platform text,
  p_device_label text,
  p_app_version text
)
RETURNS TABLE(id uuid, platform text, device_label text, app_version text, last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_device_id uuid;
  v_created_at timestamptz;
  v_last_seen_at timestamptz;
  v_revoked_at timestamptz;
  v_inserted boolean;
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
      pg_catalog.jsonb_build_object('platform', p_platform, 'device_label', pg_catalog.btrim(p_device_label))
    );
  END IF;
  RETURN QUERY SELECT v_device_id, p_platform, pg_catalog.btrim(p_device_label), p_app_version, v_last_seen_at, v_revoked_at, v_created_at;
END;
$function$;

CREATE OR REPLACE FUNCTION public.register_current_device(
  p_installation_id_hash text, p_platform text, p_device_label text, p_app_version text
)
RETURNS TABLE(id uuid, platform text, device_label text, app_version text, last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT * FROM private.register_current_device(p_installation_id_hash, p_platform, p_device_label, p_app_version);
$function$;

REVOKE ALL ON FUNCTION private.register_current_device(text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_current_device(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_current_device(text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION private.list_my_device_registrations()
RETURNS TABLE(id uuid, platform text, device_label text, app_version text, last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to view your devices.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT d.id, d.platform, d.device_label, d.app_version, d.last_seen_at, d.revoked_at, d.created_at
  FROM public.device_registrations AS d
  WHERE d.profile_id = (SELECT auth.uid())
  ORDER BY d.last_seen_at DESC, d.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_device_registrations()
RETURNS TABLE(id uuid, platform text, device_label text, app_version text, last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT * FROM private.list_my_device_registrations();
$function$;

REVOKE ALL ON FUNCTION private.list_my_device_registrations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_my_device_registrations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_device_registrations() TO authenticated;
