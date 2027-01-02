-- Resolve PL/pgSQL ambiguity between the event_type output column and the
-- unique key used by the notification-preference upsert.
CREATE OR REPLACE FUNCTION private.update_organisation_notification_preferences(p_preferences jsonb)
RETURNS TABLE(event_type text, enabled boolean, updated_at timestamp with time zone)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_org uuid;
  v_actor uuid;
BEGIN
  v_actor := (SELECT auth.uid());

  SELECT p.organisation_id INTO v_org
  FROM public.profiles p
  WHERE p.id = v_actor
    AND p.role = 'super_admin'
    AND p.is_active = true
    AND p.approval_status = 'approved';

  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Only an active, approved Super Admin can update notification preferences.'
      USING ERRCODE = '42501';
  END IF;

  IF p_preferences IS NULL
     OR jsonb_typeof(p_preferences) <> 'object'
     OR EXISTS (
       SELECT 1
       FROM jsonb_each(p_preferences) e
       WHERE e.key NOT IN ('student_approved', 'student_rejected', 'student_absence')
          OR jsonb_typeof(e.value) <> 'boolean'
     )
     OR NOT (p_preferences ? 'student_approved')
     OR NOT (p_preferences ? 'student_rejected')
     OR NOT (p_preferences ? 'student_absence') THEN
    RAISE EXCEPTION 'Provide boolean values for all supported notification events.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.organisation_notification_preferences
    (organisation_id, event_type, enabled, updated_by, updated_at)
  SELECT v_org, e.key, (e.value #>> '{}')::boolean, v_actor, pg_catalog.now()
  FROM jsonb_each(p_preferences) e
  ON CONFLICT ON CONSTRAINT organisation_notification_preferences_org_event_key
  DO UPDATE
    SET enabled = EXCLUDED.enabled,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

  INSERT INTO public.audit_logs
    (organisation_id, actor_profile_id, actor_role, action, entity_type, outcome, metadata)
  VALUES
    (v_org, v_actor, 'super_admin', 'organisation.notification_preferences_updated',
     'organisation', 'success', jsonb_build_object('preferences', p_preferences));

  RETURN QUERY
  SELECT pref.event_type, pref.enabled, pref.updated_at
  FROM public.organisation_notification_preferences pref
  WHERE pref.organisation_id = v_org
  ORDER BY pref.event_type;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_organisation_notification_preferences(p_preferences jsonb)
RETURNS TABLE(event_type text, enabled boolean, updated_at timestamp with time zone)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT * FROM private.update_organisation_notification_preferences(p_preferences);
$function$;
