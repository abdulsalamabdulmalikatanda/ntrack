-- Super Admin institution-wide device oversight.
-- Installation hashes are deliberately never exposed to the client.

CREATE OR REPLACE FUNCTION private.list_institution_device_registrations()
RETURNS TABLE (
  id uuid,
  profile_id uuid,
  full_name text,
  email text,
  role text,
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
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor
  FROM public.profiles AS p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.role = 'super_admin';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active Super Admin can view institution device records.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    d.id,
    p.id,
    p.full_name,
    p.email,
    p.role,
    d.platform,
    d.device_label,
    d.app_version,
    d.last_seen_at,
    d.revoked_at,
    d.created_at
  FROM public.device_registrations AS d
  JOIN public.profiles AS p ON p.id = d.profile_id
  WHERE p.organisation_id = v_actor.organisation_id
  ORDER BY d.last_seen_at DESC, d.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION private.revoke_institution_device(p_device_id uuid)
RETURNS TABLE (device_id uuid, revoked_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_device public.device_registrations%ROWTYPE;
  v_revoked_at timestamptz;
BEGIN
  SELECT p.* INTO v_actor
  FROM public.profiles AS p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.role = 'super_admin';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active Super Admin can revoke institution devices.'
      USING ERRCODE = '42501';
  END IF;

  SELECT d.* INTO v_device
  FROM public.device_registrations AS d
  JOIN public.profiles AS owner ON owner.id = d.profile_id
  WHERE d.id = p_device_id
    AND owner.organisation_id = v_actor.organisation_id
  FOR UPDATE OF d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The device was not found in your institution.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_device.profile_id = v_actor.id THEN
    RAISE EXCEPTION 'For account safety, Super Admin cannot revoke the currently signed-in account device here.'
      USING ERRCODE = '42501';
  END IF;

  IF v_device.revoked_at IS NOT NULL THEN
    RETURN QUERY SELECT v_device.id, v_device.revoked_at;
    RETURN;
  END IF;

  v_revoked_at := pg_catalog.now();

  UPDATE public.device_registrations
  SET revoked_at = v_revoked_at
  WHERE id = v_device.id;

  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  VALUES (
    v_actor.organisation_id, v_actor.id, 'super_admin',
    'device.revoke', 'device', v_device.id, 'success',
    'Institution device revoked by Super Admin',
    pg_catalog.jsonb_build_object(
      'target_profile_id', v_device.profile_id,
      'platform', v_device.platform,
      'device_label', v_device.device_label
    )
  );

  RETURN QUERY SELECT v_device.id, v_revoked_at;
END;
$function$;

REVOKE ALL ON FUNCTION private.list_institution_device_registrations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.revoke_institution_device(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_institution_device_registrations()
RETURNS TABLE (
  id uuid,
  profile_id uuid,
  full_name text,
  email text,
  role text,
  platform text,
  device_label text,
  app_version text,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT * FROM private.list_institution_device_registrations();
$function$;

CREATE OR REPLACE FUNCTION public.revoke_institution_device(p_device_id uuid)
RETURNS TABLE (device_id uuid, revoked_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT * FROM private.revoke_institution_device(p_device_id);
$function$;

REVOKE ALL ON FUNCTION public.list_institution_device_registrations() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_institution_device(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_institution_device_registrations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_institution_device(uuid) TO authenticated;
