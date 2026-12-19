-- OnTels Academy — Operations and supporting records (Draft 0008)
-- TARGET: clean project knnyitasoeenacazwiqx, after Drafts 0001–0007.
-- REVIEW DRAFT ONLY. Do not apply to Supabase or the protected legacy N-Tels project.
-- Auth invitations and notifications are processed by trusted Edge Functions.
-- No secrets, push tokens, invitation bearer tokens or private files are exposed.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Fail closed when the preceding migration track is incomplete
-- ---------------------------------------------------------------------------

DO $preflight$
DECLARE
  v_name text;
BEGIN
  FOREACH v_name IN ARRAY ARRAY[
    'public.organisations','public.profiles','public.student_profiles',
    'public.training_batches','public.batch_enrolments',
    'public.attendance_records','public.attendance_audit_logs'
  ]
  LOOP
    IF pg_catalog.to_regclass(v_name) IS NULL THEN
      RAISE EXCEPTION 'Draft 0008 preflight failed: required relation % is missing.', v_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF pg_catalog.to_regprocedure('private.can_view_profile(uuid)') IS NULL
     OR pg_catalog.to_regprocedure('private.can_manage_batch_attendance(uuid,uuid)') IS NULL
     OR pg_catalog.to_regprocedure('private.is_active_super_admin()') IS NULL THEN
    RAISE EXCEPTION 'Draft 0008 preflight failed: Draft 0007 security helpers are missing.'
      USING ERRCODE = '55000';
  END IF;

  IF pg_catalog.to_regclass('storage.objects') IS NULL
     OR pg_catalog.to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION 'Draft 0008 requires Supabase Storage to be enabled.'
      USING ERRCODE = '55000';
  END IF;
END;
$preflight$;

-- ---------------------------------------------------------------------------
-- 2. Staff invitations
-- ---------------------------------------------------------------------------
-- Invitations are created and sent only by a trusted Edge Function.
-- Store a SHA-256 token hash, never the bearer token. The Edge Function uses
-- Auth Admin inviteUserByEmail from a server environment, then accepts the
-- invitation only after verifying the signed-in user's email and token.
-- Role is limited to Admin/Instructor; no public signup can select a staff role.

CREATE TABLE public.account_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  email text NOT NULL CHECK (email = pg_catalog.lower(email)),
  invited_role text NOT NULL CHECK (invited_role IN ('admin','instructor')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','revoked','expired')),
  invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL,
  accepted_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_invitation_acceptance_consistent CHECK (
    (status = 'accepted' AND accepted_profile_id IS NOT NULL AND accepted_at IS NOT NULL)
    OR (status <> 'accepted' AND accepted_profile_id IS NULL AND accepted_at IS NULL)
  ),
  CONSTRAINT account_invitation_revocation_consistent CHECK (
    (status = 'revoked' AND revoked_at IS NOT NULL)
    OR (status <> 'revoked' AND revoked_at IS NULL)
  )
);

CREATE UNIQUE INDEX account_invitations_one_pending_email_role_org
  ON public.account_invitations (organisation_id, email, invited_role)
  WHERE status = 'pending';

CREATE INDEX account_invitations_expiry_idx
  ON public.account_invitations (expires_at)
  WHERE status = 'pending';

-- ---------------------------------------------------------------------------
-- 3. Absence notification queue
-- ---------------------------------------------------------------------------
-- The database queues a notification when an attendance row becomes absent.
-- A trusted Edge Function sends email and updates delivery state. It must
-- never send directly from the browser or store provider credentials here.

CREATE TABLE public.absence_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  attendance_record_id uuid NOT NULL UNIQUE
    REFERENCES public.attendance_records(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  student_profile_id uuid NOT NULL
    REFERENCES public.student_profiles(profile_id) ON DELETE RESTRICT,
  recipient_email text NOT NULL CHECK (
    recipient_email = pg_catalog.lower(recipient_email)
  ),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','processing','sent','failed','cancelled')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  processing_started_at timestamptz,
  sent_at timestamptz,
  provider_message_id text,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT absence_notification_session_batch_fk
    FOREIGN KEY (organisation_id, session_id, batch_id)
    REFERENCES public.batch_sessions (organisation_id, id, batch_id) ON DELETE RESTRICT,
  CONSTRAINT absence_notification_student_org_fk
    FOREIGN KEY (organisation_id, student_profile_id)
    REFERENCES public.student_profiles (organisation_id, profile_id) ON DELETE RESTRICT,
  CONSTRAINT absence_notification_sent_consistent CHECK (
    (status = 'sent' AND sent_at IS NOT NULL)
    OR (status <> 'sent' AND sent_at IS NULL)
  )
);

CREATE INDEX absence_notifications_queue_idx
  ON public.absence_notifications (next_attempt_at, created_at)
  WHERE status IN ('queued','failed');

CREATE INDEX absence_notifications_org_created_idx
  ON public.absence_notifications (organisation_id, created_at DESC);

-- Keep the recipient email as a snapshot so a later profile email change does
-- not redirect an already queued absence notice.
CREATE FUNCTION private.queue_absence_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text;
BEGIN
  IF NEW.attendance_status = 'absent' THEN
    SELECT pg_catalog.lower(p.email)
      INTO v_email
    FROM public.profiles AS p
    WHERE p.id = NEW.student_profile_id
      AND p.role = 'student'
      AND p.is_active = true;

    IF v_email IS NOT NULL THEN
      INSERT INTO public.absence_notifications (
        organisation_id, attendance_record_id, session_id, batch_id,
        student_profile_id, recipient_email
      )
      VALUES (
        NEW.organisation_id, NEW.id, NEW.session_id, NEW.batch_id,
        NEW.student_profile_id, v_email
      )
      ON CONFLICT (attendance_record_id) DO NOTHING;
    END IF;
  ELSE
    UPDATE public.absence_notifications
    SET status = 'cancelled',
        processing_started_at = NULL,
        updated_at = pg_catalog.now()
    WHERE attendance_record_id = NEW.id
      AND status IN ('queued','failed');
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER attendance_queue_absence_notification
  AFTER INSERT OR UPDATE OF attendance_status
  ON public.attendance_records
  FOR EACH ROW
  EXECUTE FUNCTION private.queue_absence_notification();

-- ---------------------------------------------------------------------------
-- 4. Device registrations (no biometrics and no push secrets)
-- ---------------------------------------------------------------------------
-- Stores only app-install metadata. Push tokens and provider credentials are
-- intentionally excluded; add a separate server-only encrypted design if push
-- notifications are later approved.

CREATE TABLE public.device_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  installation_id_hash text NOT NULL
    CHECK (installation_id_hash ~ '^[0-9a-f]{64}$'),
  platform text NOT NULL CHECK (platform IN ('web','android','ios')),
  device_label text CHECK (
    device_label IS NULL OR length(pg_catalog.btrim(device_label)) <= 100
  ),
  app_version text CHECK (
    app_version IS NULL OR length(pg_catalog.btrim(app_version)) <= 40
  ),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_registrations_profile_installation_unique
    UNIQUE (profile_id, installation_id_hash)
);

CREATE INDEX device_registrations_profile_active_idx
  ON public.device_registrations (profile_id, last_seen_at DESC)
  WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------------------
-- 5. Certificates
-- ---------------------------------------------------------------------------
-- Issuance is performed by a trusted server process after checking the
-- configured award criteria. Criteria are stored as an immutable snapshot.

CREATE TABLE public.certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  student_profile_id uuid NOT NULL,
  course_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  certificate_number text NOT NULL,
  status text NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued','revoked')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  revocation_reason text,
  attendance_percentage numeric(5,2)
    CHECK (attendance_percentage IS NULL OR attendance_percentage BETWEEN 0 AND 100),
  criteria_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (pg_catalog.jsonb_typeof(criteria_snapshot) = 'object'),
  storage_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT certificates_number_org_unique
    UNIQUE (organisation_id, certificate_number),
  CONSTRAINT certificates_student_org_fk
    FOREIGN KEY (organisation_id, student_profile_id)
    REFERENCES public.student_profiles (organisation_id, profile_id) ON DELETE RESTRICT,
  CONSTRAINT certificates_course_org_fk
    FOREIGN KEY (organisation_id, course_id)
    REFERENCES public.courses (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificates_batch_org_fk
    FOREIGN KEY (organisation_id, batch_id)
    REFERENCES public.training_batches (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificates_revocation_consistent CHECK (
    (status = 'revoked' AND revoked_at IS NOT NULL
      AND revoked_by IS NOT NULL
      AND nullif(pg_catalog.btrim(revocation_reason), '') IS NOT NULL)
    OR (status = 'issued' AND revoked_at IS NULL
      AND revoked_by IS NULL AND revocation_reason IS NULL)
  )
);

CREATE INDEX certificates_student_issued_idx
  ON public.certificates (student_profile_id, issued_at DESC);

-- Certificate records are immutable after issuance except for one-way
-- revocation. A revoked certificate cannot be re-issued by editing the row.
CREATE FUNCTION private.guard_certificate_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Certificate records cannot be deleted.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'issued'
     OR NEW.status <> 'revoked'
     OR NEW.revoked_at IS NULL
     OR NEW.revoked_by IS NULL
     OR nullif(pg_catalog.btrim(NEW.revocation_reason), '') IS NULL
     OR (pg_catalog.to_jsonb(NEW) - ARRAY['status','revoked_at','revoked_by','revocation_reason'])
        IS DISTINCT FROM
        (pg_catalog.to_jsonb(OLD) - ARRAY['status','revoked_at','revoked_by','revocation_reason']) THEN
    RAISE EXCEPTION 'A certificate may only transition once from issued to revoked; all other fields are immutable.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER certificates_immutable_after_issue
  BEFORE UPDATE OR DELETE ON public.certificates
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_certificate_mutation();

-- ---------------------------------------------------------------------------
-- 6. General administrative audit log
-- ---------------------------------------------------------------------------
-- Append-only, server-written record for invitations, account lifecycle,
-- catalogue/batch changes, certificate issue/revocation and device revocation.
-- Do not put passwords, tokens, secrets or unnecessary personal data in payloads.

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid REFERENCES public.organisations(id) ON DELETE RESTRICT,
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL
    CHECK (actor_role IN ('super_admin','admin','instructor','student','system')),
  action text NOT NULL CHECK (
    action ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,3}$'
  ),
  entity_type text NOT NULL CHECK (
    entity_type IN (
      'account_invitation','profile','student_registration','course',
      'batch','instructor_assignment','student_enrolment','timetable',
      'attendance','certificate','device'
    )
  ),
  entity_id uuid,
  outcome text NOT NULL DEFAULT 'success'
    CHECK (outcome IN ('success','denied','failed')),
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (pg_catalog.jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_logs_org_created_idx
  ON public.audit_logs (organisation_id, created_at DESC);
CREATE INDEX audit_logs_actor_created_idx
  ON public.audit_logs (actor_profile_id, created_at DESC);

CREATE FUNCTION private.reject_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Administrative audit history is append-only.'
    USING ERRCODE = '42501';
END;
$function$;

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION private.reject_audit_log_mutation();

-- ---------------------------------------------------------------------------
-- 7. Updated-at triggers
-- ---------------------------------------------------------------------------

CREATE TRIGGER absence_notifications_set_updated_at
  BEFORE UPDATE ON public.absence_notifications
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 8. Row-level security
-- ---------------------------------------------------------------------------

ALTER TABLE public.account_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.absence_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Invitations and audit logs are intentionally not directly readable by
-- browser roles. Trusted Edge Functions return only safe, filtered summaries.
-- The 0007 blanket authenticated SELECT grant is explicitly removed here.
REVOKE ALL ON TABLE public.account_invitations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.account_invitations, public.audit_logs TO service_role;

-- Students can see only their own notification delivery state; authorised
-- staff can see notices for batches they manage. No browser write policies.
CREATE POLICY absence_notifications_read_scoped
  ON public.absence_notifications FOR SELECT TO authenticated
  USING (
    student_profile_id = (SELECT auth.uid())
    OR private.can_manage_batch_attendance(organisation_id, batch_id)
    OR (SELECT private.is_active_super_admin())
  );

-- A user can view only their own registered app installations.
CREATE POLICY device_registrations_read_self
  ON public.device_registrations FOR SELECT TO authenticated
  USING (profile_id = (SELECT auth.uid()));

-- Students see their own certificates; authorised staff see the batch records
-- they manage. Super Admin has platform-wide read access.
CREATE POLICY certificates_read_scoped
  ON public.certificates FOR SELECT TO authenticated
  USING (
    student_profile_id = (SELECT auth.uid())
    OR private.can_manage_batch_attendance(organisation_id, batch_id)
    OR (SELECT private.is_active_super_admin())
  );

-- No INSERT/UPDATE/DELETE policy is created for these operational tables.
-- Trusted Edge Functions use service_role and validate every requested action.

GRANT SELECT ON TABLE public.absence_notifications,
  public.device_registrations, public.certificates TO authenticated;
GRANT ALL ON TABLE public.absence_notifications,
  public.device_registrations, public.certificates TO service_role;

-- ---------------------------------------------------------------------------
-- 9. Private Storage policies
-- ---------------------------------------------------------------------------
-- Buckets must be provisioned separately through Supabase Storage API/Dashboard:
-- profile-photos (private; image MIME types; 5 MB limit)
-- id-cards       (private; generated by trusted server only)
-- certificates   (private; generated by trusted server only)
--
-- Path convention for profile-photos: profiles/<auth-user-uuid>/<filename>.
-- The profile photo owner may upload/update/delete their own files. An Admin,
-- Super Admin or assigned Instructor may read a student's photo through the
-- can_view_profile helper. No client policies are created for ID/certificate
-- files; trusted Edge Functions authorize and issue short-lived signed URLs.

CREATE POLICY profile_photos_read_scoped
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos'
    AND pg_catalog.array_length(storage.foldername(name), 1) >= 2
    AND (storage.foldername(name))[1] = 'profiles'
    AND CASE
      WHEN (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN private.can_view_profile((storage.foldername(name))[2]::uuid)
      ELSE false
    END
  );

CREATE POLICY profile_photos_insert_own
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = 'profiles'
    AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
    AND owner_id = (SELECT auth.uid())::text
  );

CREATE POLICY profile_photos_update_own
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = 'profiles'
    AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
    AND owner_id = (SELECT auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = 'profiles'
    AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
    AND owner_id = (SELECT auth.uid())::text
  );

CREATE POLICY profile_photos_delete_own
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = 'profiles'
    AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
    AND owner_id = (SELECT auth.uid())::text
  );

-- ---------------------------------------------------------------------------
-- 10. Grants and private function execution
-- ---------------------------------------------------------------------------
-- The 0007 migration deliberately removes default browser function execution.
-- Trigger functions remain server-internal. The queue trigger is not callable
-- by clients. No new browser-callable SECURITY DEFINER RPC is introduced.

REVOKE EXECUTE ON FUNCTION private.queue_absence_notification()
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.reject_audit_log_mutation()
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.guard_certificate_mutation()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.queue_absence_notification() TO service_role;
GRANT EXECUTE ON FUNCTION private.reject_audit_log_mutation() TO service_role;
GRANT EXECUTE ON FUNCTION private.guard_certificate_mutation() TO service_role;

-- Explicit Data API grants are required for authenticated SELECT access to the
-- three RLS-protected operational tables, even on projects with auto-exposure
-- disabled. No browser write privileges are granted.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.absence_notifications, public.device_registrations,
  public.certificates FROM PUBLIC, anon, authenticated;

COMMIT;

-- Operational implementation still required outside SQL:
-- 1. Edge Function: create/revoke/accept staff invitations. Use Auth Admin API
--    only server-side; verify invitation token hash + exact Auth email before
--    assigning admin/instructor. Never trust user_metadata for role/org.
-- 2. Edge Function + scheduler: claim queued absence notifications, send email,
--    record attempts and retry transient failures with bounded backoff.
-- 3. Edge Functions: register/revoke device installations; never store biometrics
--    or browser-visible push credentials.
-- 4. Certificate service: calculate award criteria from finalised attendance,
--    issue/revoke certificates, write audit_logs and store PDFs privately.
-- 5. Provision the three private Storage buckets with the documented limits.
-- 6. The public schema tables must be explicitly enabled for the Data API in
--    project settings if the project uses the newer opt-in exposure model.
