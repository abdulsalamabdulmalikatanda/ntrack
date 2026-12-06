-- OnTels Academy shared email notification outbox.
-- This migration is prepared for review only; do not apply until reviewed.
-- Approval/rejection enqueueing is transactional through the registration trigger.
BEGIN;

CREATE TABLE public.notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN (
    'student_approved', 'student_rejected', 'student_absence'
  )),
  entity_id uuid NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  recipient_email text NOT NULL CHECK (recipient_email = pg_catalog.lower(recipient_email)),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (pg_catalog.jsonb_typeof(payload) = 'object'),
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
  CONSTRAINT notification_outbox_sent_consistent CHECK (
    (status = 'sent' AND sent_at IS NOT NULL)
    OR (status <> 'sent' AND sent_at IS NULL)
  )
);

CREATE INDEX notification_outbox_queue_idx
  ON public.notification_outbox (next_attempt_at, created_at)
  WHERE status IN ('queued','failed');

CREATE INDEX notification_outbox_org_created_idx
  ON public.notification_outbox (organisation_id, created_at DESC);

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_outbox FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.notification_outbox TO service_role;

CREATE FUNCTION private.queue_student_review_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_student_number text;
  v_event text;
  v_payload jsonb;
BEGIN
  IF NEW.status NOT IN ('approved','rejected')
     OR OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles AS p
  WHERE p.id = NEW.profile_id
    AND p.role = 'student';

  IF NOT FOUND OR nullif(pg_catalog.btrim(v_profile.email), '') IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'approved' THEN
    SELECT sp.student_number INTO v_student_number
    FROM public.student_profiles AS sp
    WHERE sp.profile_id = NEW.profile_id
      AND sp.organisation_id = NEW.organisation_id;

    IF v_student_number IS NULL THEN
      RAISE EXCEPTION 'Approved student identity is missing; notification was not queued.'
        USING ERRCODE = '23514';
    END IF;

    v_event := 'student_approved';
    v_payload := pg_catalog.jsonb_build_object(
      'full_name', v_profile.full_name,
      'student_number', v_student_number
    );
  ELSE
    v_event := 'student_rejected';
    v_payload := pg_catalog.jsonb_build_object(
      'full_name', v_profile.full_name,
      'rejection_reason', NEW.rejection_reason
    );
  END IF;

  INSERT INTO public.notification_outbox (
    organisation_id, event_type, entity_id, idempotency_key,
    recipient_email, payload
  )
  VALUES (
    NEW.organisation_id,
    v_event,
    NEW.id,
    'student-registration:' || NEW.id::text || ':' || NEW.status,
    pg_catalog.lower(v_profile.email),
    v_payload
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER student_registration_queue_review_email
  AFTER UPDATE OF status ON public.student_registrations
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION private.queue_student_review_email();

CREATE FUNCTION private.claim_notification_outbox(p_limit integer DEFAULT 10)
RETURNS SETOF public.notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'Claim limit must be between 1 and 20.'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT n.id
    FROM public.notification_outbox AS n
    WHERE (
        (n.status IN ('queued','failed') AND n.next_attempt_at <= pg_catalog.now())
        OR (n.status = 'processing'
            AND n.processing_started_at < pg_catalog.now() - interval '15 minutes')
      )
      AND n.attempt_count < 6
    ORDER BY n.next_attempt_at, n.created_at
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  )
  UPDATE public.notification_outbox AS n
  SET status = 'processing',
      attempt_count = n.attempt_count + 1,
      processing_started_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  FROM candidates AS c
  WHERE n.id = c.id
  RETURNING n.*;
END;
$function$;

REVOKE EXECUTE ON FUNCTION private.queue_student_review_email()
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.claim_notification_outbox(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.claim_notification_outbox(integer)
  TO service_role;


-- Public API wrapper is callable only by service_role. The implementation
-- remains in the non-exposed private schema.
CREATE FUNCTION public.claim_notification_outbox(p_limit integer DEFAULT 10)
RETURNS SETOF public.notification_outbox
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT * FROM private.claim_notification_outbox(p_limit);
$function$;

REVOKE EXECUTE ON FUNCTION public.claim_notification_outbox(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_outbox(integer)
  TO service_role;

COMMIT;
