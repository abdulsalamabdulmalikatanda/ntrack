-- Configurable student and staff identity formats, managed by Super Admin.
-- Existing identifiers are intentionally left unchanged; only newly inserted IDs use the configured format.

ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS student_id_prefix text NOT NULL DEFAULT 'ONT',
  ADD COLUMN IF NOT EXISTS staff_id_prefix text NOT NULL DEFAULT 'STF',
  ADD COLUMN IF NOT EXISTS id_sequence_digits smallint NOT NULL DEFAULT 3;

ALTER TABLE public.organisations
  ADD CONSTRAINT organisations_student_id_prefix_check
    CHECK (student_id_prefix ~ '^[A-Z][A-Z0-9]{1,9}$'),
  ADD CONSTRAINT organisations_staff_id_prefix_check
    CHECK (staff_id_prefix ~ '^[A-Z][A-Z0-9]{1,9}$'),
  ADD CONSTRAINT organisations_id_sequence_digits_check
    CHECK (id_sequence_digits BETWEEN 3 AND 8);

ALTER TABLE public.student_profiles
  DROP CONSTRAINT IF EXISTS student_profiles_student_number_check;

ALTER TABLE public.student_profiles
  ADD CONSTRAINT student_profiles_student_number_check
  CHECK (student_number ~ '^[A-Z][A-Z0-9]{1,9}-[0-9]{2}-[0-9]{3,}$');

CREATE OR REPLACE FUNCTION private.apply_configured_student_id_format()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_prefix text;
  v_digits smallint;
  v_year text;
  v_sequence text;
BEGIN
  SELECT o.student_id_prefix, o.id_sequence_digits
    INTO v_prefix, v_digits
  FROM public.organisations o
  WHERE o.id = NEW.organisation_id;

  v_year := pg_catalog.substring(NEW.student_number FROM '^[A-Z][A-Z0-9]{1,9}-([0-9]{2})-');
  v_sequence := pg_catalog.substring(NEW.student_number FROM '-([0-9]+)$');

  IF v_prefix IS NULL OR v_year IS NULL OR v_sequence IS NULL THEN
    RAISE EXCEPTION 'The generated student ID is invalid or institution ID settings are missing.'
      USING ERRCODE = '23514';
  END IF;

  NEW.student_number := v_prefix || '-' || v_year || '-'
    || pg_catalog.lpad(v_sequence, v_digits, '0');
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS apply_configured_student_id_format ON public.student_profiles;
CREATE TRIGGER apply_configured_student_id_format
BEFORE INSERT ON public.student_profiles
FOR EACH ROW EXECUTE FUNCTION private.apply_configured_student_id_format();

CREATE OR REPLACE FUNCTION private.apply_configured_digital_id_format()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_prefix text;
  v_digits smallint;
  v_year text;
  v_sequence text;
BEGIN
  SELECT
    CASE WHEN NEW.person_role = 'student' THEN o.student_id_prefix ELSE o.staff_id_prefix END,
    o.id_sequence_digits
  INTO v_prefix, v_digits
  FROM public.organisations o
  WHERE o.id = NEW.organisation_id;

  v_year := pg_catalog.substring(NEW.id_number FROM '^[A-Z][A-Z0-9]{1,9}-([0-9]{2})-');
  v_sequence := pg_catalog.substring(NEW.id_number FROM '-([0-9]+)$');

  IF v_prefix IS NULL OR v_year IS NULL OR v_sequence IS NULL THEN
    RAISE EXCEPTION 'The generated digital ID is invalid or institution ID settings are missing.'
      USING ERRCODE = '23514';
  END IF;

  NEW.id_number := v_prefix || '-' || v_year || '-'
    || pg_catalog.lpad(v_sequence, v_digits, '0');
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS apply_configured_digital_id_format ON public.digital_id_cards;
CREATE TRIGGER apply_configured_digital_id_format
BEFORE INSERT ON public.digital_id_cards
FOR EACH ROW EXECUTE FUNCTION private.apply_configured_digital_id_format();

CREATE OR REPLACE FUNCTION private.update_organisation_id_settings(
  p_student_prefix text,
  p_staff_prefix text,
  p_sequence_digits smallint
)
RETURNS TABLE (
  id uuid,
  student_id_prefix text,
  staff_id_prefix text,
  id_sequence_digits smallint,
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
    AND p.role = 'super_admin';

  IF NOT FOUND OR v_actor.organisation_id IS NULL THEN
    RAISE EXCEPTION 'Only an active, approved Super Admin can change institution ID settings.'
      USING ERRCODE = '42501';
  END IF;

  IF p_student_prefix IS NULL OR p_student_prefix !~ '^[A-Z][A-Z0-9]{1,9}$' THEN
    RAISE EXCEPTION 'Student prefix must be 2–10 uppercase letters or numbers and start with a letter.'
      USING ERRCODE = '22023';
  END IF;

  IF p_staff_prefix IS NULL OR p_staff_prefix !~ '^[A-Z][A-Z0-9]{1,9}$' THEN
    RAISE EXCEPTION 'Staff prefix must be 2–10 uppercase letters or numbers and start with a letter.'
      USING ERRCODE = '22023';
  END IF;

  IF p_student_prefix = p_staff_prefix THEN
    RAISE EXCEPTION 'Student and staff prefixes must be different.'
      USING ERRCODE = '22023';
  END IF;

  IF p_sequence_digits IS NULL OR p_sequence_digits < 3 OR p_sequence_digits > 8 THEN
    RAISE EXCEPTION 'Sequence length must be between 3 and 8 digits.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.organisations o
  SET student_id_prefix = p_student_prefix,
      staff_id_prefix = p_staff_prefix,
      id_sequence_digits = p_sequence_digits,
      updated_at = pg_catalog.now()
  WHERE o.id = v_actor.organisation_id
    AND o.is_active = true
  RETURNING * INTO v_org;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The active institution could not be found.'
      USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.audit_logs (
    organisation_id, actor_profile_id, actor_role, action,
    entity_type, entity_id, outcome, reason, metadata
  )
  VALUES (
    v_org.id, v_actor.id, 'super_admin', 'organisation.id_settings_updated',
    'organisation', v_org.id, 'success',
    'Institution student and staff ID formats updated.',
    pg_catalog.jsonb_build_object(
      'student_id_prefix', v_org.student_id_prefix,
      'staff_id_prefix', v_org.staff_id_prefix,
      'id_sequence_digits', v_org.id_sequence_digits,
      'existing_ids_changed', false
    )
  );

  RETURN QUERY SELECT v_org.id, v_org.student_id_prefix, v_org.staff_id_prefix,
    v_org.id_sequence_digits, v_org.updated_at;
END;
$function$;

REVOKE ALL ON FUNCTION private.update_organisation_id_settings(text,text,smallint) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_organisation_id_settings(
  p_student_prefix text,
  p_staff_prefix text,
  p_sequence_digits smallint
)
RETURNS TABLE (
  id uuid,
  student_id_prefix text,
  staff_id_prefix text,
  id_sequence_digits smallint,
  updated_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT * FROM private.update_organisation_id_settings(
    p_student_prefix, p_staff_prefix, p_sequence_digits
  );
$function$;

REVOKE ALL ON FUNCTION public.update_organisation_id_settings(text,text,smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_organisation_id_settings(text,text,smallint) TO authenticated;
