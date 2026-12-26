-- Institution profile settings: address, logo asset path and default academic period.
ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS logo_path text,
  ADD COLUMN IF NOT EXISTS default_academic_period_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'organisations_default_academic_period_id_fkey'
      AND conrelid = 'public.organisations'::regclass
  ) THEN
    ALTER TABLE public.organisations
      ADD CONSTRAINT organisations_default_academic_period_id_fkey
      FOREIGN KEY (default_academic_period_id)
      REFERENCES public.academic_periods(id)
      ON DELETE SET NULL;
  END IF;
END;
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('institution-assets', 'institution-assets', true, 3145728,
        ARRAY['image/jpeg', 'image/png', 'image/webp']::text[])
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = 3145728,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']::text[];

DROP POLICY IF EXISTS institution_assets_super_admin_insert ON storage.objects;
CREATE POLICY institution_assets_super_admin_insert
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'institution-assets'
  AND (storage.foldername(name))[1] = (
    SELECT p.organisation_id::text
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND p.organisation_id IS NOT NULL
  )
  AND (storage.foldername(name))[2] = 'logo'
);

DROP POLICY IF EXISTS institution_assets_super_admin_update ON storage.objects;
CREATE POLICY institution_assets_super_admin_update
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'institution-assets'
  AND (storage.foldername(name))[1] = (
    SELECT p.organisation_id::text
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND p.organisation_id IS NOT NULL
  )
  AND (storage.foldername(name))[2] = 'logo'
)
WITH CHECK (
  bucket_id = 'institution-assets'
  AND (storage.foldername(name))[1] = (
    SELECT p.organisation_id::text
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND p.organisation_id IS NOT NULL
  )
  AND (storage.foldername(name))[2] = 'logo'
);

DROP POLICY IF EXISTS institution_assets_super_admin_delete ON storage.objects;
CREATE POLICY institution_assets_super_admin_delete
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'institution-assets'
  AND (storage.foldername(name))[1] = (
    SELECT p.organisation_id::text
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND p.organisation_id IS NOT NULL
  )
  AND (storage.foldername(name))[2] = 'logo'
);

CREATE OR REPLACE FUNCTION private.update_organisation_profile_extended(
  p_name text,
  p_timezone text,
  p_contact_email text,
  p_contact_phone text,
  p_address text,
  p_default_academic_period_id uuid,
  p_logo_path text
)
RETURNS TABLE (
  id uuid,
  name text,
  timezone text,
  contact_email text,
  contact_phone text,
  address text,
  logo_path text,
  default_academic_period_id uuid,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_org public.organisations%ROWTYPE;
BEGIN
  SELECT p.* INTO v_actor
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.role = 'super_admin'
    AND p.organisation_id IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active, approved Super Admin can update the institution profile.'
      USING ERRCODE = '42501';
  END IF;

  IF nullif(pg_catalog.btrim(p_name), '') IS NULL
     OR pg_catalog.length(pg_catalog.btrim(p_name)) > 120 THEN
    RAISE EXCEPTION 'Enter an institution name between 1 and 120 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone
  ) THEN
    RAISE EXCEPTION 'Select a valid time zone.' USING ERRCODE = '22023';
  END IF;

  IF p_contact_email IS NOT NULL
     AND nullif(pg_catalog.btrim(p_contact_email), '') IS NOT NULL
     AND p_contact_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$' THEN
    RAISE EXCEPTION 'Enter a valid contact email address.' USING ERRCODE = '22023';
  END IF;

  IF p_address IS NOT NULL AND pg_catalog.length(pg_catalog.btrim(p_address)) > 250 THEN
    RAISE EXCEPTION 'Institution address must not exceed 250 characters.' USING ERRCODE = '22023';
  END IF;

  IF p_default_academic_period_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.academic_periods ap
    WHERE ap.id = p_default_academic_period_id
      AND ap.organisation_id = v_actor.organisation_id
      AND ap.status IN ('active', 'planned')
  ) THEN
    RAISE EXCEPTION 'Choose an active or planned academic period belonging to this institution.'
      USING ERRCODE = '22023';
  END IF;

  IF p_logo_path IS NOT NULL AND (
    p_logo_path !~ ('^' || v_actor.organisation_id::text || '/logo/[A-Za-z0-9._-]+[.](png|jpg|jpeg|webp)$')
    OR NOT EXISTS (
      SELECT 1 FROM storage.objects so
      WHERE so.bucket_id = 'institution-assets' AND so.name = p_logo_path
    )
  ) THEN
    RAISE EXCEPTION 'The institution logo file is invalid or was not uploaded to the institution asset bucket.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.organisations o
  SET name = pg_catalog.btrim(p_name),
      timezone = p_timezone,
      contact_email = nullif(pg_catalog.btrim(p_contact_email), ''),
      contact_phone = nullif(pg_catalog.btrim(p_contact_phone), ''),
      address = nullif(pg_catalog.btrim(p_address), ''),
      default_academic_period_id = p_default_academic_period_id,
      logo_path = p_logo_path,
      updated_at = pg_catalog.now()
  WHERE o.id = v_actor.organisation_id AND o.is_active = true
  RETURNING * INTO v_org;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The active institution could not be found.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  VALUES (
    v_org.id, v_actor.id, 'super_admin', 'organisation.profile_updated',
    'organisation', v_org.id, 'success',
    'Institution profile settings updated.',
    pg_catalog.jsonb_build_object(
      'fields', pg_catalog.jsonb_build_array(
        'name', 'timezone', 'contact_email', 'contact_phone',
        'address', 'default_academic_period_id', 'logo_path'
      )
    )
  );

  RETURN QUERY SELECT v_org.id, v_org.name, v_org.timezone,
    v_org.contact_email, v_org.contact_phone, v_org.address,
    v_org.logo_path, v_org.default_academic_period_id, v_org.updated_at;
END;
$function$;

REVOKE ALL ON FUNCTION private.update_organisation_profile_extended(
  text, text, text, text, text, uuid, text
) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_organisation_profile_extended(
  p_name text,
  p_timezone text,
  p_contact_email text,
  p_contact_phone text,
  p_address text,
  p_default_academic_period_id uuid,
  p_logo_path text
)
RETURNS TABLE (
  id uuid,
  name text,
  timezone text,
  contact_email text,
  contact_phone text,
  address text,
  logo_path text,
  default_academic_period_id uuid,
  updated_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT * FROM private.update_organisation_profile_extended(
    p_name, p_timezone, p_contact_email, p_contact_phone,
    p_address, p_default_academic_period_id, p_logo_path
  );
$function$;

REVOKE ALL ON FUNCTION public.update_organisation_profile_extended(
  text, text, text, text, text, uuid, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_organisation_profile_extended(
  text, text, text, text, text, uuid, text
) TO authenticated;
