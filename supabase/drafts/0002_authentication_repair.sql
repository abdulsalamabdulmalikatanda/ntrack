-- OnTells Academy — Migration 0002: authentication lifecycle and student registration approval
-- REVIEW DRAFT ONLY. Apply only after Migration 0001 is verified in staging.
-- Existing records are preserved; no orphan account or profile repair is attempted.

BEGIN;

DO $preflight$
BEGIN
  IF (SELECT count(*) FROM public.organisations WHERE slug = 'ontells') <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one OnTells organisation with slug ontells.';
  END IF;
  IF to_regclass('public.student_number_seq') IS NULL THEN
    RAISE EXCEPTION 'Required public.student_number_seq is missing.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.triggers
    WHERE trigger_schema='public' AND event_object_table='students'
      AND trigger_name='set_student_number'
  ) THEN
    RAISE EXCEPTION 'Required students.set_student_number trigger is missing.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.triggers
    WHERE trigger_schema='auth' AND event_object_table='users'
      AND trigger_name='on_auth_user_created'
  ) THEN
    RAISE EXCEPTION 'Expected auth.users signup trigger is missing.';
  END IF;
END;
$preflight$;

-- Legacy profiles remain approved; new self-registrations start pending.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approval_reviewed_by uuid,
  ADD COLUMN IF NOT EXISTS approval_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_rejection_reason text;

DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.profiles'::regclass AND conname='profiles_approval_status_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_approval_status_check
      CHECK (approval_status IN ('pending','approved','rejected','review_required'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.profiles'::regclass AND conname='profiles_approval_reviewed_by_fkey') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_approval_reviewed_by_fkey
      FOREIGN KEY (approval_reviewed_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.profiles'::regclass AND conname='profiles_rejection_reason_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_rejection_reason_check
      CHECK (approval_status <> 'rejected' OR nullif(btrim(approval_rejection_reason),'') IS NOT NULL);
  END IF;
END;
$constraints$;

CREATE INDEX IF NOT EXISTS profiles_pending_student_registrations_idx
  ON public.profiles (organisation_id, created_at)
  WHERE role='student' AND approval_status='pending';

-- Maintain Migration 0001's authenticated SELECT-only grant baseline.
REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.profiles FROM authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;

-- Ordinary clients cannot insert profiles or alter protected identity/tenant/role/approval fields.
CREATE OR REPLACE FUNCTION public.guard_profile_security_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF current_user IN ('postgres','supabase_admin','service_role') THEN
    RETURN NEW;
  END IF;
  IF TG_OP='INSERT' THEN
    RAISE EXCEPTION 'Profile creation is restricted to trusted server-side flows.'
      USING ERRCODE='42501';
  END IF;
  IF ROW(NEW.id,NEW.email,NEW.organisation_id,NEW.role,NEW.is_active,
         NEW.approval_status,NEW.approval_reviewed_by,NEW.approval_reviewed_at,
         NEW.approval_rejection_reason)
     IS DISTINCT FROM
     ROW(OLD.id,OLD.email,OLD.organisation_id,OLD.role,OLD.is_active,
         OLD.approval_status,OLD.approval_reviewed_by,OLD.approval_reviewed_at,
         OLD.approval_rejection_reason) THEN
    RAISE EXCEPTION 'Protected profile fields require a trusted server-side flow.'
      USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_profile_security_fields_trigger ON public.profiles;
CREATE TRIGGER guard_profile_security_fields_trigger
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_security_fields();

REVOKE ALL ON FUNCTION public.guard_profile_security_fields() FROM PUBLIC, anon, authenticated;

-- Self-registration always creates a pending student for the configured OnTells organisation.
-- User metadata cannot set role, organisation, activation, or approval.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_organisation_id uuid;
  v_full_name text;
BEGIN
  IF NEW.email IS NULL OR btrim(NEW.email)='' THEN
    RAISE EXCEPTION 'Email registration is required.' USING ERRCODE='22023';
  END IF;

  SELECT o.id INTO v_organisation_id
  FROM public.organisations AS o WHERE o.slug='ontells';

  IF v_organisation_id IS NULL THEN
    RAISE EXCEPTION 'OnTells organisation configuration is missing.' USING ERRCODE='55000';
  END IF;

  v_full_name := nullif(btrim(NEW.raw_user_meta_data->>'full_name'),'');
  IF v_full_name IS NULL THEN v_full_name := split_part(NEW.email,'@',1); END IF;

  INSERT INTO public.profiles(id,organisation_id,email,full_name,role,is_active,approval_status)
  VALUES(NEW.id,v_organisation_id,NEW.email,v_full_name,'student',true,'pending');

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- Atomic decision. Only service_role may execute; reviewer and target are revalidated here.
CREATE OR REPLACE FUNCTION public.review_student_registration(
  p_student_profile_id uuid,
  p_reviewer_profile_id uuid,
  p_decision text,
  p_rejection_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_reviewer record;
  v_target record;
  v_organisation_id uuid;
  v_student_id uuid;
  v_reason text;
BEGIN
  IF p_reviewer_profile_id IS NULL THEN
    RAISE EXCEPTION 'Reviewer identity is required.' USING ERRCODE='42501';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN
    RAISE EXCEPTION 'Invalid review decision.' USING ERRCODE='22023';
  END IF;

  v_reason := nullif(btrim(p_rejection_reason),'');
  IF p_decision='rejected' AND (v_reason IS NULL OR char_length(v_reason)<10 OR char_length(v_reason)>500) THEN
    RAISE EXCEPTION 'Rejection reason must be between 10 and 500 characters.' USING ERRCODE='22023';
  END IF;
  IF p_decision='approved' AND p_rejection_reason IS NOT NULL THEN
    RAISE EXCEPTION 'Rejection reason is not valid for approval.' USING ERRCODE='22023';
  END IF;

  SELECT p.id,p.role,p.organisation_id,p.is_active
    INTO v_reviewer
  FROM public.profiles AS p
  WHERE p.id=p_reviewer_profile_id
  FOR SHARE;

  IF NOT FOUND OR v_reviewer.is_active IS DISTINCT FROM true
     OR v_reviewer.role NOT IN ('admin','super_admin') THEN
    RAISE EXCEPTION 'Reviewer is not authorised.' USING ERRCODE='42501';
  END IF;

  SELECT o.id INTO v_organisation_id
  FROM public.organisations AS o WHERE o.slug='ontells';
  IF v_organisation_id IS NULL THEN
    RAISE EXCEPTION 'OnTells organisation configuration is missing.' USING ERRCODE='55000';
  END IF;

  IF v_reviewer.role='admin' AND v_reviewer.organisation_id IS DISTINCT FROM v_organisation_id THEN
    RAISE EXCEPTION 'Administrator is not assigned to OnTells.' USING ERRCODE='42501';
  END IF;

  SELECT p.id,p.role,p.organisation_id,p.approval_status,p.is_active
    INTO v_target
  FROM public.profiles AS p
  WHERE p.id=p_student_profile_id
  FOR UPDATE;

  IF NOT FOUND OR v_target.role IS DISTINCT FROM 'student'
     OR v_target.organisation_id IS NULL
     OR (v_reviewer.role='admin' AND v_target.organisation_id IS DISTINCT FROM v_organisation_id) THEN
    RAISE EXCEPTION 'Student registration was not found.' USING ERRCODE='P0002';
  END IF;

  IF v_target.approval_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Student registration is no longer pending.' USING ERRCODE='55000';
  END IF;
  IF v_target.is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Inactive registration cannot be reviewed.' USING ERRCODE='55000';
  END IF;
  IF EXISTS(SELECT 1 FROM public.students s WHERE s.profile_id=p_student_profile_id) THEN
    RAISE EXCEPTION 'Student record already exists.' USING ERRCODE='23505';
  END IF;

  IF p_decision='approved' THEN
    INSERT INTO public.students(profile_id,organisation_id,admission_date,is_active)
    VALUES(p_student_profile_id,v_target.organisation_id,
      (pg_catalog.now() AT TIME ZONE 'Africa/Lagos')::date,true)
    RETURNING id INTO v_student_id;

    UPDATE public.profiles
    SET approval_status='approved',
        approval_reviewed_by=p_reviewer_profile_id,
        approval_reviewed_at=pg_catalog.clock_timestamp(),
        approval_rejection_reason=NULL,
        updated_at=pg_catalog.clock_timestamp()
    WHERE id=p_student_profile_id;
  ELSE
    UPDATE public.profiles
    SET approval_status='rejected',
        approval_reviewed_by=p_reviewer_profile_id,
        approval_reviewed_at=pg_catalog.clock_timestamp(),
        approval_rejection_reason=v_reason,
        is_active=false,
        updated_at=pg_catalog.clock_timestamp()
    WHERE id=p_student_profile_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object('student_id',v_student_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.review_student_registration(uuid,uuid,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_student_registration(uuid,uuid,text,text)
  TO service_role;

COMMIT;
