-- Allow a student to request review of a previously revoked installation.
CREATE OR REPLACE FUNCTION private.request_device_reactivation(
  p_installation_id_hash text,
  p_platform text,
  p_device_label text,
  p_app_version text
)
RETURNS TABLE(device_id uuid, approval_status text, revoked_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE v_actor public.profiles%ROWTYPE; v_device public.device_registrations%ROWTYPE;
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

CREATE OR REPLACE FUNCTION public.request_device_reactivation(
  p_installation_id_hash text, p_platform text, p_device_label text, p_app_version text
)
RETURNS TABLE(device_id uuid, approval_status text, revoked_at timestamptz, created_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT * FROM private.request_device_reactivation(
    p_installation_id_hash, p_platform, p_device_label, p_app_version
  );
$$;
REVOKE ALL ON FUNCTION private.request_device_reactivation(text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.request_device_reactivation(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_device_reactivation(text, text, text, text) TO authenticated;
