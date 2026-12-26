-- Student device approval and attendance QR enforcement.
ALTER TABLE public.device_registrations
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.device_registrations
  DROP CONSTRAINT IF EXISTS device_registrations_approval_status_check;
ALTER TABLE public.device_registrations
  ADD CONSTRAINT device_registrations_approval_status_check
  CHECK (approval_status IN ('pending', 'approved', 'rejected'));

-- Grandfather existing installations to avoid unexpected lockouts.
UPDATE public.device_registrations
SET approval_status = 'approved', approved_at = COALESCE(approved_at, created_at)
WHERE approval_status IS DISTINCT FROM 'approved';

CREATE OR REPLACE FUNCTION private.set_new_device_approval_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE v_role text;
BEGIN
  SELECT p.role INTO v_role FROM public.profiles p
  WHERE p.id = NEW.profile_id AND p.is_active = true;
  IF v_role = 'student' THEN
    NEW.approval_status := 'pending';
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
  ELSE
    NEW.approval_status := 'approved';
    NEW.approved_at := pg_catalog.now();
    NEW.approved_by := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_device_approval_status_before_insert ON public.device_registrations;
CREATE TRIGGER set_device_approval_status_before_insert
BEFORE INSERT ON public.device_registrations
FOR EACH ROW EXECUTE FUNCTION private.set_new_device_approval_status();

CREATE OR REPLACE FUNCTION private.list_institution_device_approvals()
RETURNS TABLE(
  id uuid, profile_id uuid, full_name text, email text, role text,
  platform text, device_label text, app_version text,
  last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz,
  approval_status text, approved_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE v_actor public.profiles%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
    AND p.approval_status = 'approved' AND p.role = 'super_admin';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active Super Admin can view institution device approvals.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT d.id, p.id, p.full_name, p.email, p.role, d.platform, d.device_label,
    d.app_version, d.last_seen_at, d.revoked_at, d.created_at, d.approval_status, d.approved_at
  FROM public.device_registrations d
  JOIN public.profiles p ON p.id = d.profile_id
  WHERE p.organisation_id = v_actor.organisation_id
  ORDER BY CASE d.approval_status WHEN 'pending' THEN 0 ELSE 1 END, d.last_seen_at DESC, d.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_institution_device_approvals()
RETURNS TABLE(
  id uuid, profile_id uuid, full_name text, email text, role text,
  platform text, device_label text, app_version text,
  last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz,
  approval_status text, approved_at timestamptz
)
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT * FROM private.list_institution_device_approvals(); $$;

REVOKE ALL ON FUNCTION private.list_institution_device_approvals() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_institution_device_approvals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_institution_device_approvals() TO authenticated;

CREATE OR REPLACE FUNCTION private.approve_institution_device(p_device_id uuid)
RETURNS TABLE(device_id uuid, approved_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_device public.device_registrations%ROWTYPE;
  v_now timestamptz := pg_catalog.now();
BEGIN
  SELECT p.* INTO v_actor FROM public.profiles p
  WHERE p.id = (SELECT auth.uid()) AND p.is_active = true
    AND p.approval_status = 'approved' AND p.role = 'super_admin';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active Super Admin can approve institution devices.' USING ERRCODE = '42501';
  END IF;
  SELECT d.* INTO v_device
  FROM public.device_registrations d
  JOIN public.profiles owner ON owner.id = d.profile_id
  WHERE d.id = p_device_id AND owner.organisation_id = v_actor.organisation_id
  FOR UPDATE OF d;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The device was not found in your institution.' USING ERRCODE = 'P0002';
  END IF;
  IF v_device.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'A revoked device cannot be approved.' USING ERRCODE = '55000';
  END IF;
  IF v_device.approval_status = 'approved' THEN
    RETURN QUERY SELECT v_device.id, v_device.approved_at;
    RETURN;
  END IF;
  IF v_device.approval_status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending devices can be approved.' USING ERRCODE = '55000';
  END IF;
  UPDATE public.device_registrations
  SET approval_status = 'approved', approved_at = v_now, approved_by = v_actor.id
  WHERE id = v_device.id;
  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action, entity_type,
    entity_id, outcome, reason, metadata
  ) VALUES (
    v_actor.organisation_id, v_actor.id, 'super_admin', 'device.approve',
    'device', v_device.id, 'success', 'New student device approved by Super Admin',
    pg_catalog.jsonb_build_object('target_profile_id', v_device.profile_id,
      'platform', v_device.platform, 'device_label', v_device.device_label)
  );
  RETURN QUERY SELECT v_device.id, v_now;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_institution_device(p_device_id uuid)
RETURNS TABLE(device_id uuid, approved_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT * FROM private.approve_institution_device(p_device_id); $$;

REVOKE ALL ON FUNCTION private.approve_institution_device(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_institution_device(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_institution_device(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.list_my_device_registrations_with_approval()
RETURNS TABLE(
  id uuid, platform text, device_label text, app_version text,
  last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz,
  approval_status text, approved_at timestamptz
)
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT d.id, d.platform, d.device_label, d.app_version, d.last_seen_at,
    d.revoked_at, d.created_at, d.approval_status, d.approved_at
  FROM public.device_registrations d
  WHERE d.profile_id = (SELECT auth.uid())
  ORDER BY d.last_seen_at DESC, d.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.list_my_device_registrations_with_approval()
RETURNS TABLE(
  id uuid, platform text, device_label text, app_version text,
  last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz,
  approval_status text, approved_at timestamptz
)
LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $$ SELECT * FROM private.list_my_device_registrations_with_approval(); $$;

REVOKE ALL ON FUNCTION private.list_my_device_registrations_with_approval() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_my_device_registrations_with_approval() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_device_registrations_with_approval() TO authenticated;

CREATE OR REPLACE FUNCTION private.assert_current_device_approved(p_installation_id_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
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
      AND d.revoked_at IS NULL AND d.approval_status = 'approved'
  ) THEN
    RAISE EXCEPTION 'This device is awaiting Super Admin approval or has been revoked. You cannot check in from this device yet.' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.assert_current_device_approved(text) FROM PUBLIC, anon, authenticated;

-- Replace student QR RPCs with versions that require the calling installation's hash.
DO $migration$
DECLARE v_def text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef('private.student_check_in_via_institution_qr(text,uuid)'::regprocedure) INTO v_def;
  v_def := pg_catalog.replace(v_def,
    'private.student_check_in_via_institution_qr(p_organisation_slug text, p_session_id uuid)',
    'private.student_check_in_via_institution_qr(p_organisation_slug text, p_session_id uuid, p_installation_id_hash text)');
  v_def := pg_catalog.replace(v_def, E'BEGIN\n  IF v_actor_id IS NULL THEN',
    E'BEGIN\n  PERFORM private.assert_current_device_approved(p_installation_id_hash);\n  IF v_actor_id IS NULL THEN');
  DROP FUNCTION public.student_check_in_via_institution_qr(text,uuid);
  DROP FUNCTION private.student_check_in_via_institution_qr(text,uuid);
  EXECUTE v_def;
  EXECUTE $create$
    CREATE FUNCTION public.student_check_in_via_institution_qr(p_organisation_slug text, p_session_id uuid, p_installation_id_hash text)
    RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path TO ''
    AS $fn$ SELECT private.student_check_in_via_institution_qr(p_organisation_slug, p_session_id, p_installation_id_hash); $fn$
  $create$;
  REVOKE ALL ON FUNCTION public.student_check_in_via_institution_qr(text,uuid,text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.student_check_in_via_institution_qr(text,uuid,text) TO authenticated;

  SELECT pg_catalog.pg_get_functiondef('private.student_check_in_with_session_qr(uuid,text)'::regprocedure) INTO v_def;
  v_def := pg_catalog.replace(v_def,
    'private.student_check_in_with_session_qr(p_session_id uuid, p_raw_token text)',
    'private.student_check_in_with_session_qr(p_session_id uuid, p_raw_token text, p_installation_id_hash text)');
  v_def := pg_catalog.replace(v_def, E'BEGIN\n  IF v_actor_id IS NULL THEN',
    E'BEGIN\n  PERFORM private.assert_current_device_approved(p_installation_id_hash);\n  IF v_actor_id IS NULL THEN');
  DROP FUNCTION public.student_check_in_with_session_qr(uuid,text);
  DROP FUNCTION private.student_check_in_with_session_qr(uuid,text);
  EXECUTE v_def;
  EXECUTE $create$
    CREATE FUNCTION public.student_check_in_with_session_qr(p_session_id uuid, p_raw_token text, p_installation_id_hash text)
    RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path TO ''
    AS $fn$ SELECT private.student_check_in_with_session_qr(p_session_id, p_raw_token, p_installation_id_hash); $fn$
  $create$;
  REVOKE ALL ON FUNCTION public.student_check_in_with_session_qr(uuid,text,text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.student_check_in_with_session_qr(uuid,text,text) TO authenticated;
END;
$migration$;
