-- Ensure Admin and Super Admin ID-card requests stay inside their own institution.
CREATE OR REPLACE FUNCTION private.request_digital_id_card(p_profile_id uuid)
RETURNS public.digital_id_cards LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid()); v_actor_role text; v_actor_org uuid;
  v_target public.profiles%ROWTYPE; v_student_number text; v_id_number text;
  v_year smallint; v_sequence bigint; v_card public.digital_id_cards%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication is required.' USING errcode='28000'; END IF;
  SELECT role,organisation_id INTO v_actor_role,v_actor_org FROM public.profiles
    WHERE id=v_actor_id AND is_active=true;
  IF v_actor_role IS NULL THEN RAISE EXCEPTION 'An active account is required.' USING errcode='42501'; END IF;
  SELECT * INTO v_target FROM public.profiles
    WHERE id=p_profile_id AND is_active=true FOR UPDATE;
  IF NOT FOUND OR v_target.role NOT IN ('student','instructor') THEN
    RAISE EXCEPTION 'An active student or instructor profile is required.' USING errcode='P0002';
  END IF;
  IF NOT ((v_actor_id=p_profile_id) OR
    (v_actor_role IN ('admin','super_admin') AND v_actor_org IS NOT NULL AND v_actor_org=v_target.organisation_id)) THEN
    RAISE EXCEPTION 'You cannot request this ID card.' USING errcode='42501';
  END IF;
  IF v_target.role='student' THEN
    IF v_target.approval_status<>'approved' THEN
      RAISE EXCEPTION 'Student account approval is required before requesting an ID card.' USING errcode='55000';
    END IF;
    SELECT student_number INTO v_student_number FROM public.student_profiles
      WHERE profile_id=p_profile_id AND organisation_id=v_target.organisation_id AND status='active';
    IF v_student_number IS NULL THEN RAISE EXCEPTION 'An active student identity is required.' USING errcode='55000'; END IF;
    v_id_number:=v_student_number;
  ELSE
    v_year:=(extract(year from pg_catalog.timezone(coalesce(
      (SELECT timezone FROM public.organisations WHERE id=v_target.organisation_id),'UTC'),
      pg_catalog.now()))::integer % 100)::smallint;
    SELECT id_number INTO v_id_number FROM public.digital_id_cards WHERE profile_id=p_profile_id;
    IF v_id_number IS NULL THEN
      INSERT INTO private.staff_id_counters(organisation_id,admission_year,last_value)
        VALUES(v_target.organisation_id,v_year,1)
        ON CONFLICT(organisation_id,admission_year)
        DO UPDATE SET last_value=private.staff_id_counters.last_value+1
        RETURNING last_value INTO v_sequence;
      v_id_number:='STF-'||pg_catalog.lpad(v_year::text,2,'0')||'-'||pg_catalog.lpad(v_sequence::text,3,'0');
    END IF;
  END IF;
  INSERT INTO public.digital_id_cards(organisation_id,profile_id,person_role,id_number,status)
    VALUES(v_target.organisation_id,p_profile_id,v_target.role,v_id_number,'pending')
    ON CONFLICT(profile_id) DO UPDATE SET
      status=CASE WHEN public.digital_id_cards.status='rejected' THEN 'pending' ELSE public.digital_id_cards.status END,
      requested_at=CASE WHEN public.digital_id_cards.status='rejected' THEN pg_catalog.now() ELSE public.digital_id_cards.requested_at END,
      reviewed_at=CASE WHEN public.digital_id_cards.status='rejected' THEN NULL ELSE public.digital_id_cards.reviewed_at END,
      reviewed_by=CASE WHEN public.digital_id_cards.status='rejected' THEN NULL ELSE public.digital_id_cards.reviewed_by END,
      rejection_reason=CASE WHEN public.digital_id_cards.status='rejected' THEN NULL ELSE public.digital_id_cards.rejection_reason END,
      updated_at=pg_catalog.now() RETURNING * INTO v_card;
  RETURN v_card;
END;
$function$;