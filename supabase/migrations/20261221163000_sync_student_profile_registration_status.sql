-- Keep the trusted profile approval state aligned with the validated registration status.
CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_organisation_id uuid;
  v_full_name text;
  v_phone text;
  v_programme text;
  v_programme_id uuid;
  v_course_ids uuid[];
  v_course_names text[];
  v_courses text[];
  v_registration_status text;
  v_registration_id uuid;
  v_invitation public.account_invitations%rowtype;
  v_course_count integer;
BEGIN
  SELECT o.id INTO v_organisation_id
  FROM public.organisations AS o
  WHERE o.slug = 'ontels-academy' AND o.is_active = true;

  IF v_organisation_id IS NULL THEN
    RAISE EXCEPTION 'OnTels Academy organisation configuration is missing.'
      USING errcode = '55000';
  END IF;

  SELECT ai.* INTO v_invitation
  FROM public.account_invitations AS ai
  WHERE ai.organisation_id = v_organisation_id
    AND ai.email = pg_catalog.lower(NEW.email)
    AND ai.status = 'pending'
    AND ai.expires_at > pg_catalog.now()
  ORDER BY ai.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    INSERT INTO public.profiles (
      id, organisation_id, role, full_name, email, phone, department,
      is_active, approval_status
    )
    VALUES (
      NEW.id, v_organisation_id, v_invitation.invited_role,
      COALESCE(
        v_invitation.invited_full_name,
        NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
        pg_catalog.split_part(NEW.email, '@', 1)
      ),
      pg_catalog.lower(NEW.email), v_invitation.invited_phone,
      v_invitation.department, true, 'approved'
    )
    ON CONFLICT (id) DO UPDATE
      SET organisation_id = excluded.organisation_id,
          role = excluded.role,
          full_name = excluded.full_name,
          email = excluded.email,
          phone = excluded.phone,
          department = excluded.department,
          is_active = true,
          approval_status = 'approved',
          updated_at = pg_catalog.now();
    RETURN NEW;
  END IF;

  v_full_name := COALESCE(
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    NULLIF(pg_catalog.split_part(NEW.email, '@', 1), '')
  );
  IF v_full_name IS NULL THEN v_full_name := 'New student'; END IF;
  v_phone := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone'), '');

  INSERT INTO public.profiles (
    id, organisation_id, role, full_name, email, phone,
    is_active, approval_status
  )
  VALUES (
    NEW.id, v_organisation_id, 'student', v_full_name,
    pg_catalog.lower(NEW.email), v_phone, true, 'review_required'
  )
  ON CONFLICT (id) DO NOTHING;

  IF NEW.raw_user_meta_data ? 'programme_id'
     OR NEW.raw_user_meta_data ? 'course_ids' THEN
    BEGIN
      v_programme_id := NULLIF(NEW.raw_user_meta_data ->> 'programme_id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'The selected programme is invalid.' USING errcode = '22023';
    END;

    IF v_programme_id IS NULL OR
       pg_catalog.jsonb_typeof(NEW.raw_user_meta_data -> 'course_ids') <> 'array' THEN
      RAISE EXCEPTION 'Choose a valid programme and at least one course.' USING errcode = '22023';
    END IF;

    SELECT p.name INTO v_programme
    FROM public.programmes p
    WHERE p.id = v_programme_id
      AND p.organisation_id = v_organisation_id
      AND p.is_active = true;

    IF v_programme IS NULL THEN
      RAISE EXCEPTION 'The selected programme is no longer available.' USING errcode = '22023';
    END IF;

    SELECT COALESCE(pg_catalog.array_agg(value::uuid ORDER BY ordinality), ARRAY[]::uuid[])
    INTO v_course_ids
    FROM pg_catalog.jsonb_array_elements_text(NEW.raw_user_meta_data -> 'course_ids')
      WITH ORDINALITY AS selected(value, ordinality);

    IF pg_catalog.cardinality(v_course_ids) < 1 OR pg_catalog.cardinality(v_course_ids) > 20
       OR pg_catalog.cardinality(v_course_ids) <> (
         SELECT pg_catalog.count(DISTINCT course_id)::integer
         FROM pg_catalog.unnest(v_course_ids) AS chosen(course_id)
       ) THEN
      RAISE EXCEPTION 'Select between 1 and 20 different courses.' USING errcode = '22023';
    END IF;

    SELECT
      pg_catalog.array_agg(c.title ORDER BY selected.ordinality),
      pg_catalog.count(*)::integer
    INTO v_course_names, v_course_count
    FROM pg_catalog.unnest(v_course_ids) WITH ORDINALITY AS selected(course_id, ordinality)
    JOIN public.courses c
      ON c.id = selected.course_id
     AND c.organisation_id = v_organisation_id
     AND c.programme_id = v_programme_id
     AND c.is_active = true;

    IF COALESCE(v_course_count, 0) <> pg_catalog.cardinality(v_course_ids) THEN
      RAISE EXCEPTION 'One or more selected courses are inactive or do not belong to this programme.' USING errcode = '22023';
    END IF;

    v_registration_status := CASE
      WHEN v_phone IS NOT NULL THEN 'pending'
      ELSE 'review_required'
    END;

    INSERT INTO public.student_registrations (
      profile_id, organisation_id, programme_id, programme_name,
      selected_course_names, status, submitted_at
    )
    VALUES (
      NEW.id, v_organisation_id, v_programme_id, v_programme,
      v_course_names, v_registration_status,
      CASE WHEN v_registration_status = 'pending' THEN pg_catalog.now() ELSE NULL END
    )
    RETURNING id INTO v_registration_id;

    INSERT INTO public.student_registration_courses (
      registration_id, organisation_id, course_id
    )
    SELECT v_registration_id, v_organisation_id, chosen.course_id
    FROM pg_catalog.unnest(v_course_ids) AS chosen(course_id);

    UPDATE public.profiles
    SET approval_status = v_registration_status, updated_at = pg_catalog.now()
    WHERE id = NEW.id;

    INSERT INTO public.audit_logs (
      organisation_id, actor_profile_id, actor_role, action,
      entity_type, entity_id, outcome, reason, metadata
    )
    VALUES (
      v_organisation_id, NEW.id, 'student', 'student.registration_submitted',
      'student_registration', v_registration_id, 'success', NULL,
      pg_catalog.jsonb_build_object(
        'programme_id', v_programme_id,
        'course_ids', to_jsonb(v_course_ids),
        'course_count', pg_catalog.cardinality(v_course_ids)
      )
    );
  ELSE
    -- Older sign-up clients and Google-first accounts cannot be treated as
    -- complete catalogue registrations; keep them out of the approval queue
    -- until their programme/course choices are reviewed.
    v_programme := NULLIF(pg_catalog.btrim(
      COALESCE(NEW.raw_user_meta_data ->> 'program', NEW.raw_user_meta_data ->> 'programme')
    ), '');
    SELECT COALESCE(
      pg_catalog.array_agg(pg_catalog.btrim(course_name)),
      ARRAY[]::text[]
    )
    INTO v_courses
    FROM pg_catalog.unnest(
      pg_catalog.regexp_split_to_array(COALESCE(NEW.raw_user_meta_data ->> 'course', ''), ',')
    ) AS course_name
    WHERE pg_catalog.btrim(course_name) <> '';

    INSERT INTO public.student_registrations (
      profile_id, organisation_id, programme_name, selected_course_names,
      status, submitted_at
    )
    VALUES (
      NEW.id, v_organisation_id, v_programme, v_courses,
      'review_required', NULL
    );
  END IF;

  RETURN NEW;
END;
$function$

