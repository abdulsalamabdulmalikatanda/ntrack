-- Student registration decisions are reserved for Admin and Super Admin.
-- Instructor access is intentionally removed at the database entry point as well
-- as the frontend and Edge Function layers.

CREATE OR REPLACE FUNCTION public.review_student_registration(
  p_registration_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS TABLE(registration_id uuid, decision text, student_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.is_active = true
      AND p.role IN ('admin', 'super_admin')
  ) THEN
    RAISE EXCEPTION 'Only active Admin and Super Admin accounts may review student registrations.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
      AND p.is_active = true
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.student_registrations r
      ON r.id = p_registration_id
     AND r.organisation_id = p.organisation_id
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
      AND p.is_active = true
  ) THEN
    RAISE EXCEPTION 'You may review registrations only in your institution.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT *
  FROM private.review_student_registration(
    p_registration_id,
    p_decision,
    p_reason
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.review_student_registration(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_student_registration(uuid, text, text) TO authenticated;
