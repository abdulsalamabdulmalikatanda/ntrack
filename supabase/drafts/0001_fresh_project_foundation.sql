-- OnTels Academy — Fresh project foundation (Draft 0001)
-- TARGET: new Supabase project knnyitasoeenacazwiqx only.
-- REVIEW DRAFT: do not apply until reviewed and tested in a disposable/staging database.
-- This migration is designed for an EMPTY project. It must not be run against
-- the old N-Tels production database or any database containing legacy tables.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Private schema and safe defaults
-- ---------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- Public-schema objects are opt-in for the Data API. Keep default privileges
-- restrictive even if the platform's project-level defaults change.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- The browser will not write identity, registration, or approval records
-- directly. Trusted Edge Functions / database triggers own those operations.
GRANT USAGE ON SCHEMA public TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Institution
-- ---------------------------------------------------------------------------

CREATE TABLE public.organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 160),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  timezone text NOT NULL DEFAULT 'Africa/Lagos',
  contact_email text,
  contact_phone text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.organisations (name, slug, timezone)
VALUES ('OnTels Academy', 'ontels-academy', 'Africa/Lagos');

-- ---------------------------------------------------------------------------
-- 3. Profiles: trusted role and account lifecycle fields
-- ---------------------------------------------------------------------------

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organisation_id uuid REFERENCES public.organisations(id) ON DELETE RESTRICT,
  role text NOT NULL DEFAULT 'student'
    CHECK (role IN ('super_admin', 'admin', 'instructor', 'student')),
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 160),
  email text NOT NULL,
  phone text,
  avatar_url text,
  is_active boolean NOT NULL DEFAULT true,
  approval_status text NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('incomplete', 'pending', 'approved', 'rejected', 'review_required')),
  approval_reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approval_reviewed_at timestamptz,
  approval_rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT profiles_review_fields_consistent CHECK (
    (approval_status = 'rejected' AND nullif(btrim(approval_rejection_reason), '') IS NOT NULL)
    OR (approval_status <> 'rejected')
  )
);

CREATE INDEX profiles_organisation_role_idx
  ON public.profiles (organisation_id, role, is_active);
CREATE INDEX profiles_pending_review_idx
  ON public.profiles (organisation_id, created_at)
  WHERE role = 'student' AND approval_status IN ('pending', 'review_required');

-- ---------------------------------------------------------------------------
-- 4. Initial registration intake
-- ---------------------------------------------------------------------------
-- This intentionally stores the programme/course names supplied by the
-- current signup screen. Migration 0002 will normalise these into catalogue
-- foreign keys once programmes and courses exist. It does not trust user
-- metadata for role, organisation, activation, or approval.

CREATE TABLE public.student_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  programme_name text,
  selected_course_names text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL
    CHECK (status IN ('incomplete', 'pending', 'approved', 'rejected', 'review_required')),
  submitted_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_registration_programme_length CHECK (
    programme_name IS NULL OR length(btrim(programme_name)) BETWEEN 2 AND 160
  ),
  CONSTRAINT student_registration_course_count CHECK (
    cardinality(selected_course_names) <= 20
  ),
  CONSTRAINT student_registration_rejection_reason CHECK (
    status <> 'rejected' OR nullif(btrim(rejection_reason), '') IS NOT NULL
  )
);

CREATE INDEX student_registrations_review_queue_idx
  ON public.student_registrations (organisation_id, created_at)
  WHERE status IN ('pending', 'review_required');

-- ---------------------------------------------------------------------------
-- 5. Updated-at helper
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.set_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER organisations_set_updated_at
  BEFORE UPDATE ON public.organisations
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER student_registrations_set_updated_at
  BEFORE UPDATE ON public.student_registrations
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Auth signup trigger
-- ---------------------------------------------------------------------------
-- All public signups become students. The trigger deliberately ignores any
-- user_metadata role/organisation/status fields. Trusted staff invitation
-- provisioning will be added separately and will use server-controlled logic.

CREATE FUNCTION private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_organisation_id uuid;
  v_full_name text;
  v_phone text;
  v_programme text;
  v_courses text[];
  v_registration_status text;
BEGIN
  SELECT o.id
    INTO v_organisation_id
  FROM public.organisations AS o
  WHERE o.slug = 'ontels-academy'
    AND o.is_active = true;

  IF v_organisation_id IS NULL THEN
    RAISE EXCEPTION 'OnTels Academy organisation configuration is missing.'
      USING ERRCODE = '55000';
  END IF;

  v_full_name := pg_catalog.coalesce(
    nullif(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    nullif(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    nullif(pg_catalog.split_part(NEW.email, '@', 1), '')
  );

  IF v_full_name IS NULL THEN
    v_full_name := 'New student';
  END IF;

  v_phone := nullif(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone'), '');
  v_programme := nullif(pg_catalog.btrim(
    pg_catalog.coalesce(
      NEW.raw_user_meta_data ->> 'program',
      NEW.raw_user_meta_data ->> 'programme'
    )
  ), '');

  SELECT pg_catalog.coalesce(
    pg_catalog.array_agg(pg_catalog.btrim(course_name)),
    ARRAY[]::text[]
  )
  INTO v_courses
  FROM pg_catalog.unnest(
    pg_catalog.regexp_split_to_array(
      pg_catalog.coalesce(NEW.raw_user_meta_data ->> 'course', ''),
      ','
    )
  ) AS course_name
  WHERE pg_catalog.btrim(course_name) <> '';

  IF v_programme IS NOT NULL AND pg_catalog.cardinality(v_courses) > 0 THEN
    v_registration_status := 'pending';
  ELSE
    v_registration_status := 'review_required';
  END IF;

  INSERT INTO public.profiles (
    id, organisation_id, role, full_name, email, phone,
    is_active, approval_status
  )
  VALUES (
    NEW.id, v_organisation_id, 'student', v_full_name,
    pg_catalog.lower(NEW.email), v_phone, true, v_registration_status
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.student_registrations (
    profile_id, organisation_id, programme_name,
    selected_course_names, status, submitted_at
  )
  VALUES (
    NEW.id, v_organisation_id, v_programme, v_courses,
    v_registration_status,
    CASE WHEN v_registration_status = 'pending' THEN pg_catalog.now() ELSE NULL END
  )
  ON CONFLICT (profile_id) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- 7. Row Level Security and minimal browser grants
-- ---------------------------------------------------------------------------

ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_registrations ENABLE ROW LEVEL SECURITY;

-- The helper runs with its owner's privileges so the organisation lookup does
-- not recurse through the profiles RLS policy. It returns only the caller's
-- organisation UUID and is not a general-purpose data-access function.
CREATE FUNCTION private.current_organisation_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT p.organisation_id
  FROM public.profiles AS p
  WHERE p.id = (SELECT auth.uid())
    AND p.is_active = true
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION private.current_organisation_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_organisation_id() TO authenticated, service_role;

CREATE POLICY organisations_read_own
  ON public.organisations
  FOR SELECT TO authenticated
  USING (id = (SELECT private.current_organisation_id()));

CREATE POLICY profiles_read_self
  ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

CREATE POLICY student_registrations_read_self
  ON public.student_registrations
  FOR SELECT TO authenticated
  USING (profile_id = (SELECT auth.uid()));

-- Tables are intentionally read-only to browser clients in this foundation.
-- Approval and profile mutations will be exposed through reviewed trusted
-- Edge Functions/RPCs in later implementation steps.
REVOKE ALL ON TABLE public.organisations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.student_registrations FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.organisations TO authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT SELECT ON TABLE public.student_registrations TO authenticated;

GRANT ALL ON TABLE public.organisations TO service_role;
GRANT ALL ON TABLE public.profiles TO service_role;
GRANT ALL ON TABLE public.student_registrations TO service_role;

COMMIT;

-- No admin, instructor, or super_admin profile is created by public signup.
-- Staff invitation and Super Admin bootstrap are separate trusted operations.
