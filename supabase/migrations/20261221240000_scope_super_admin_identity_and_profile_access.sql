-- Enforce institution boundaries for profile visibility, ID requests, ID review and student QR credentials.

CREATE OR REPLACE FUNCTION private.can_view_profile(p_profile_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid()); v_actor_role text; v_actor_org uuid;
  v_target_role text; v_target_org uuid;
BEGIN
  IF v_actor_id IS NULL OR p_profile_id IS NULL THEN RETURN false; END IF;
  SELECT role,organisation_id INTO v_actor_role,v_actor_org FROM public.profiles
    WHERE id=v_actor_id AND is_active=true;
  IF v_actor_role IS NULL THEN RETURN false; END IF;
  IF v_actor_id=p_profile_id THEN RETURN true; END IF;
  SELECT role,organisation_id INTO v_target_role,v_target_org FROM public.profiles
    WHERE id=p_profile_id AND is_active=true;
  IF v_target_role IS NULL THEN RETURN false; END IF;
  IF v_actor_role IN ('super_admin','admin') THEN
    RETURN v_actor_org IS NOT NULL AND v_actor_org=v_target_org;
  END IF;
  IF v_actor_role='instructor' AND v_target_role='student'
     AND v_actor_org IS NOT NULL AND v_actor_org=v_target_org THEN
    RETURN EXISTS (
      SELECT 1 FROM public.batch_instructors bi
      JOIN public.batch_enrolments e ON e.organisation_id=bi.organisation_id AND e.batch_id=bi.batch_id
      JOIN public.organisations o ON o.id=bi.organisation_id
      WHERE bi.organisation_id=v_actor_org AND bi.instructor_profile_id=v_actor_id
        AND bi.status='active'
        AND bi.starts_on<=pg_catalog.timezone(o.timezone,pg_catalog.now())::date
        AND (bi.ends_on IS NULL OR bi.ends_on>=pg_catalog.timezone(o.timezone,pg_catalog.now())::date)
        AND e.student_profile_id=p_profile_id AND e.status='active'
        AND e.starts_on<=pg_catalog.timezone(o.timezone,pg_catalog.now())::date
        AND (e.ends_on IS NULL OR e.ends_on>=pg_catalog.timezone(o.timezone,pg_catalog.now())::date)
      LIMIT 1
    );
  END IF;
  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.generate_missing_digital_id_requests()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid()); v_actor_role text; v_actor_org uuid;
  v_target record; v_created integer:=0;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication is required.' USING errcode='28000'; END IF;
  SELECT lower(role),organisation_id INTO v_actor_role,v_actor_org FROM public.profiles
    WHERE id=v_actor_id AND is_active=true AND approval_status='approved';
  IF v_actor_role NOT IN ('admin','super_admin') OR v_actor_org IS NULL THEN
    RAISE EXCEPTION 'Only an active institutional Admin or Super Admin can generate existing ID requests.' USING errcode='42501';
  END IF;
  FOR v_target IN
    SELECT p.id FROM public.profiles p
    WHERE p.is_active=true AND lower(p.role) IN ('student','instructor')
      AND p.organisation_id=v_actor_org
      AND NOT EXISTS (SELECT 1 FROM public.digital_id_cards c WHERE c.profile_id=p.id)
      AND ((lower(p.role)='student' AND p.approval_status='approved' AND EXISTS (
        SELECT 1 FROM public.student_profiles sp WHERE sp.profile_id=p.id
          AND sp.organisation_id=p.organisation_id AND sp.status='active'
          AND sp.student_number IS NOT NULL AND pg_catalog.btrim(sp.student_number)<>''
      )) OR lower(p.role)='instructor')
    ORDER BY p.created_at,p.id
  LOOP
    PERFORM private.request_digital_id_card(v_target.id); v_created:=v_created+1;
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('created',v_created,
    'message',CASE WHEN v_created=0 THEN 'No eligible existing users were missing ID requests.'
      ELSE 'Pending ID requests were created for eligible existing users.' END);
END;
$function$;

CREATE OR REPLACE FUNCTION private.issue_student_qr_credential(p_student_profile_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid:=(SELECT auth.uid()); v_actor_role text; v_actor_org uuid; v_student_org uuid;
  v_signing_secret text; v_token_id uuid; v_message text; v_signature text; v_token text;
  v_token_hash text; v_existing_hash text;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication is required.' USING errcode='28000'; END IF;
  SELECT role,organisation_id INTO v_actor_role,v_actor_org FROM public.profiles
    WHERE id=v_actor_id AND is_active=true;
  IF v_actor_role IS NULL THEN RAISE EXCEPTION 'An active profile is required.' USING errcode='42501'; END IF;
  SELECT sp.organisation_id INTO v_student_org FROM public.student_profiles sp
    JOIN public.profiles p ON p.id=sp.profile_id
    JOIN public.digital_id_cards c ON c.profile_id=p.id AND c.organisation_id=sp.organisation_id
      AND c.person_role='student' AND c.status='approved'
    WHERE sp.profile_id=p_student_profile_id AND sp.status='active'
      AND p.role='student' AND p.is_active=true AND p.approval_status='approved';
  IF v_student_org IS NULL THEN RAISE EXCEPTION 'An active approved student with an approved digital ID is required.' USING errcode='P0002'; END IF;
  IF NOT ((v_actor_role='student' AND v_actor_id=p_student_profile_id)
    OR (v_actor_role IN ('admin','super_admin') AND v_actor_org=v_student_org)) THEN
    RAISE EXCEPTION 'You cannot issue this student credential.' USING errcode='42501';
  END IF;
  SELECT decrypted_secret INTO v_signing_secret FROM vault.decrypted_secrets
    WHERE name='ntrack_student_id_qr_signing_key' ORDER BY created_at DESC LIMIT 1;
  IF v_signing_secret IS NULL OR v_signing_secret='' THEN RAISE EXCEPTION 'Student QR signing key is unavailable.' USING errcode='55000'; END IF;
  SELECT id,token_hash INTO v_token_id,v_existing_hash FROM public.qr_tokens
    WHERE token_type='student_identity' AND student_profile_id=p_student_profile_id
      AND organisation_id=v_student_org AND revoked_at IS NULL
    ORDER BY issued_at DESC LIMIT 1 FOR UPDATE;
  IF v_token_id IS NULL THEN v_token_id:=pg_catalog.gen_random_uuid(); END IF;
  v_message:='NTID1|'||p_student_profile_id::text||'|'||v_token_id::text;
  v_signature:=pg_catalog.encode(extensions.hmac(v_message,v_signing_secret,'sha256'),'hex');
  v_token:=v_message||'|'||v_signature;
  v_token_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_token,'UTF8')),'hex');
  IF v_existing_hash=v_token_hash THEN
    UPDATE public.qr_tokens SET revoked_at=pg_catalog.now()
      WHERE token_type='student_identity' AND student_profile_id=p_student_profile_id
        AND revoked_at IS NULL AND id<>v_token_id;
    RETURN v_token;
  END IF;
  UPDATE public.qr_tokens SET revoked_at=pg_catalog.now()
    WHERE token_type='student_identity' AND student_profile_id=p_student_profile_id AND revoked_at IS NULL;
  INSERT INTO public.qr_tokens(id,organisation_id,token_hash,token_type,student_profile_id,issued_by)
    VALUES(v_token_id,v_student_org,v_token_hash,'student_identity',p_student_profile_id,v_actor_id);
  RETURN v_token;
END;
$function$;

CREATE OR REPLACE FUNCTION private.revoke_student_qr_credential(p_student_profile_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid:=(SELECT auth.uid()); v_actor_role text; v_actor_org uuid;
  v_student_org uuid; v_count integer;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication is required.' USING errcode='28000'; END IF;
  SELECT role,organisation_id INTO v_actor_role,v_actor_org FROM public.profiles
    WHERE id=v_actor_id AND is_active=true;
  IF v_actor_role IS NULL THEN RAISE EXCEPTION 'An active profile is required.' USING errcode='42501'; END IF;
  SELECT organisation_id INTO v_student_org FROM public.student_profiles WHERE profile_id=p_student_profile_id;
  IF v_student_org IS NULL OR NOT ((v_actor_role='student' AND v_actor_id=p_student_profile_id)
    OR (v_actor_role IN ('admin','super_admin') AND v_actor_org=v_student_org)) THEN
    RAISE EXCEPTION 'You cannot revoke this student credential.' USING errcode='42501';
  END IF;
  UPDATE public.qr_tokens SET revoked_at=pg_catalog.now()
    WHERE token_type='student_identity' AND student_profile_id=p_student_profile_id
      AND organisation_id=v_student_org AND revoked_at IS NULL;
  GET DIAGNOSTICS v_count=ROW_COUNT; RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION private.review_digital_id_card(p_card_id uuid,p_decision text,p_reason text DEFAULT NULL)
RETURNS public.digital_id_cards LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid:=(SELECT auth.uid()); v_actor_role text; v_actor_org uuid;
  v_card public.digital_id_cards%ROWTYPE; v_reason text:=NULLIF(pg_catalog.btrim(p_reason),'');
  v_updated public.digital_id_cards%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication is required.' USING errcode='28000'; END IF;
  IF p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Decision must be approved or rejected.' USING errcode='22023'; END IF;
  IF p_decision='rejected' AND (v_reason IS NULL OR length(v_reason)<10 OR length(v_reason)>500) THEN
    RAISE EXCEPTION 'A rejection reason between 10 and 500 characters is required.' USING errcode='22023';
  END IF;
  IF p_decision='approved' AND p_reason IS NOT NULL THEN RAISE EXCEPTION 'Do not include a reason when approving.' USING errcode='22023'; END IF;
  SELECT role,organisation_id INTO v_actor_role,v_actor_org FROM public.profiles
    WHERE id=v_actor_id AND is_active=true AND approval_status='approved';
  IF v_actor_role NOT IN ('admin','super_admin') OR v_actor_org IS NULL THEN
    RAISE EXCEPTION 'Only an active, approved institutional Admin or Super Admin can review ID cards.' USING errcode='42501';
  END IF;
  SELECT * INTO v_card FROM public.digital_id_cards WHERE id=p_card_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ID card request not found.' USING errcode='P0002'; END IF;
  IF v_actor_org IS DISTINCT FROM v_card.organisation_id THEN
    RAISE EXCEPTION 'You may review ID cards only in your institution.' USING errcode='42501';
  END IF;
  IF v_card.status<>'pending' THEN RAISE EXCEPTION 'This ID card request has already been reviewed.' USING errcode='55000'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=v_card.profile_id
    AND p.is_active=true AND p.organisation_id=v_card.organisation_id AND p.role=v_card.person_role
    AND ((p.role='student' AND p.approval_status='approved' AND EXISTS (
      SELECT 1 FROM public.student_profiles sp WHERE sp.profile_id=p.id
        AND sp.organisation_id=v_card.organisation_id AND sp.status='active'
    )) OR p.role='instructor')) THEN
    RAISE EXCEPTION 'The profile is no longer eligible for an official ID card.' USING errcode='55000';
  END IF;
  UPDATE public.digital_id_cards SET status=p_decision,reviewed_at=pg_catalog.now(),
    reviewed_by=v_actor_id,rejection_reason=CASE WHEN p_decision='rejected' THEN v_reason ELSE NULL END,
    updated_at=pg_catalog.now() WHERE id=p_card_id RETURNING * INTO v_updated;
  INSERT INTO public.digital_id_card_reviews(organisation_id,card_id,profile_id,actor_profile_id,actor_role,previous_status,new_status,reason)
    VALUES(v_card.organisation_id,v_card.id,v_card.profile_id,v_actor_id,v_actor_role,v_card.status,p_decision,
      CASE WHEN p_decision='rejected' THEN v_reason ELSE NULL END);
  IF p_decision='approved' AND v_card.person_role='student' THEN
    PERFORM private.issue_student_qr_credential(v_card.profile_id);
  END IF;
  RETURN v_updated;
END;
$function$;

CREATE OR REPLACE FUNCTION private.is_active_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.profiles actor
    WHERE actor.id=(SELECT auth.uid()) AND actor.role='super_admin'
      AND actor.is_active=true AND actor.approval_status='approved'
      AND actor.organisation_id IS NOT NULL);
$function$;
