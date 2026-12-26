-- Stable, reproducible student ID QR credentials.
-- The raw QR payload is never stored. Its signature is derived using a Vault-held key,
-- while qr_tokens.token_hash remains the verifier used by the existing staff check-in RPC.

do $$
begin
  if not exists (
    select 1 from vault.secrets
    where name = 'ntrack_student_id_qr_signing_key'
  ) then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'ntrack_student_id_qr_signing_key',
      'Signing key for stable student digital ID QR credentials',
      null
    );
  end if;
end;
$$;

create or replace function private.issue_student_qr_credential(
  p_student_profile_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_student_org uuid;
  v_signing_secret text;
  v_token_id uuid;
  v_message text;
  v_signature text;
  v_token text;
  v_token_hash text;
  v_existing_hash text;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  select p.role, p.organisation_id
    into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_role is null then
    raise exception 'An active profile is required.' using errcode = '42501';
  end if;

  select sp.organisation_id
    into v_student_org
  from public.student_profiles sp
  join public.profiles p on p.id = sp.profile_id
  join public.digital_id_cards c on c.profile_id = p.id
      and c.organisation_id = sp.organisation_id
      and c.person_role = 'student'
      and c.status = 'approved'
  where sp.profile_id = p_student_profile_id
    and sp.status = 'active'
    and p.role = 'student'
    and p.is_active = true
    and p.approval_status = 'approved';

  if v_student_org is null then
    raise exception 'An active approved student with an approved digital ID is required.'
      using errcode = 'P0002';
  end if;

  if not (
    (v_actor_role = 'student' and v_actor_id = p_student_profile_id)
    or (v_actor_role = 'admin' and v_actor_org = v_student_org)
    or v_actor_role = 'super_admin'
  ) then
    raise exception 'You cannot issue this student credential.' using errcode = '42501';
  end if;

  select ds.decrypted_secret
    into v_signing_secret
  from vault.decrypted_secrets ds
  where ds.name = 'ntrack_student_id_qr_signing_key'
  order by ds.created_at desc
  limit 1;

  if v_signing_secret is null or v_signing_secret = '' then
    raise exception 'Student QR signing key is unavailable.'
      using errcode = '55000';
  end if;

  select q.id, q.token_hash
    into v_token_id, v_existing_hash
  from public.qr_tokens q
  where q.token_type = 'student_identity'
    and q.student_profile_id = p_student_profile_id
    and q.organisation_id = v_student_org
    and q.revoked_at is null
  order by q.issued_at desc
  limit 1
  for update;

  if v_token_id is null then
    v_token_id := pg_catalog.gen_random_uuid();
  end if;

  v_message := 'NTID1|' || p_student_profile_id::text || '|' || v_token_id::text;
  v_signature := pg_catalog.encode(
    extensions.hmac(v_message, v_signing_secret, 'sha256'),
    'hex'
  );
  v_token := v_message || '|' || v_signature;
  v_token_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')),
    'hex'
  );

  if v_existing_hash = v_token_hash then
    update public.qr_tokens
      set revoked_at = pg_catalog.now()
    where token_type = 'student_identity'
      and student_profile_id = p_student_profile_id
      and revoked_at is null
      and id <> v_token_id;
    return v_token;
  end if;

  -- Legacy random credentials cannot be reconstructed; revoke them before
  -- inserting the reproducible credential. Existing rows are never trusted.
  update public.qr_tokens
    set revoked_at = pg_catalog.now()
  where token_type = 'student_identity'
    and student_profile_id = p_student_profile_id
    and revoked_at is null;

  insert into public.qr_tokens (
    id, organisation_id, token_hash, token_type,
    student_profile_id, issued_by
  )
  values (
    v_token_id, v_student_org, v_token_hash, 'student_identity',
    p_student_profile_id, v_actor_id
  );

  return v_token;
end;
$function$;

create or replace function private.staff_check_in_student(
  p_session_id uuid,
  p_student_profile_id uuid,
  p_method text default 'manual',
  p_student_qr_token text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_session public.batch_sessions%rowtype;
  v_record_id uuid;
  v_actor_role text;
  v_token_ok boolean := false;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  if p_method not in ('manual', 'student_id_qr') then
    raise exception 'Use manual or student_id_qr for staff attendance.'
      using errcode = '22023';
  end if;

  select s.* into v_session
  from public.batch_sessions s
  where s.id = p_session_id;

  if not found or v_session.status <> 'open'
     or pg_catalog.now() < v_session.starts_at
     or pg_catalog.now() >= v_session.ends_at then
    raise exception 'This session is not accepting attendance marks.'
      using errcode = '55000';
  end if;

  if not private.can_manage_batch_attendance(
    v_session.organisation_id, v_session.batch_id
  ) then
    raise exception 'You are not authorised to mark this class.' using errcode = '42501';
  end if;

  select p.role into v_actor_role
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if p_method = 'student_id_qr' then
    if p_student_qr_token is null or length(p_student_qr_token) > 200 then
      raise exception 'A valid student QR credential is required.'
        using errcode = '22023';
    end if;

    select exists (
      select 1
      from public.qr_tokens q
      where q.token_type = 'student_identity'
        and q.student_profile_id = p_student_profile_id
        and q.organisation_id = v_session.organisation_id
        and q.token_hash = pg_catalog.encode(
          pg_catalog.sha256(pg_catalog.convert_to(p_student_qr_token, 'UTF8')),
          'hex'
        )
        and q.revoked_at is null
    ) into v_token_ok;

    if not v_token_ok then
      raise exception 'Student QR credential is invalid or revoked.'
        using errcode = '42501';
    end if;
  end if;

  if not exists (
    select 1
    from public.student_profiles sp
    join public.profiles p on p.id = sp.profile_id
    join public.batch_enrolments e
      on e.organisation_id = sp.organisation_id
     and e.student_profile_id = sp.profile_id
    where sp.profile_id = p_student_profile_id
      and sp.organisation_id = v_session.organisation_id
      and sp.status = 'active'
      and p.role = 'student'
      and p.is_active = true
      and p.approval_status = 'approved'
      and e.batch_id = v_session.batch_id
      and e.status = 'active'
      and e.starts_on <= v_session.session_date
      and (e.ends_on is null or e.ends_on >= v_session.session_date)
  ) then
    raise exception 'Student is not actively enrolled in this class.'
      using errcode = '42501';
  end if;

  insert into public.attendance_records (
    organisation_id, session_id, batch_id, student_profile_id,
    attendance_status, check_in_at, check_in_method, checked_in_by
  )
  values (
    v_session.organisation_id, v_session.id, v_session.batch_id,
    p_student_profile_id, 'present', pg_catalog.now(), p_method, v_actor_id
  )
  on conflict (session_id, student_profile_id) do nothing
  returning id into v_record_id;

  if v_record_id is null then
    raise exception 'Attendance has already been recorded for this session.'
      using errcode = '23505';
  end if;

  insert into public.attendance_audit_logs (
    organisation_id, attendance_record_id, session_id, batch_id,
    student_profile_id, actor_profile_id, actor_role, action, method, new_status
  )
  values (
    v_session.organisation_id, v_record_id, v_session.id, v_session.batch_id,
    p_student_profile_id, v_actor_id, v_actor_role,
    case when p_method = 'manual' then 'manual_mark' else 'check_in' end,
    p_method, 'present'
  );

  return v_record_id;
end;
$function$;

create or replace function private.review_digital_id_card(
  p_card_id uuid,
  p_decision text,
  p_reason text default null
)
returns public.digital_id_cards
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_card public.digital_id_cards%rowtype;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
  v_updated public.digital_id_cards%rowtype;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.' using errcode = '22023';
  end if;
  if p_decision = 'rejected' and (
    v_reason is null or length(v_reason) < 10 or length(v_reason) > 500
  ) then
    raise exception 'A rejection reason between 10 and 500 characters is required.'
      using errcode = '22023';
  end if;
  if p_decision = 'approved' and p_reason is not null then
    raise exception 'Do not include a reason when approving.' using errcode = '22023';
  end if;

  select p.role, p.organisation_id
    into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_role is null or v_actor_role not in ('admin', 'super_admin') then
    raise exception 'Only Admin or Super Admin can review ID cards.' using errcode = '42501';
  end if;

  select c.* into v_card
  from public.digital_id_cards c
  where c.id = p_card_id
  for update;

  if not found then
    raise exception 'ID card request not found.' using errcode = 'P0002';
  end if;
  if v_actor_role = 'admin' and v_actor_org is distinct from v_card.organisation_id then
    raise exception 'Admin can review ID cards only in their organisation.'
      using errcode = '42501';
  end if;
  if v_card.status <> 'pending' then
    raise exception 'This ID card request has already been reviewed.'
      using errcode = '55000';
  end if;
  if not exists (
    select 1
    from public.profiles p
    where p.id = v_card.profile_id
      and p.is_active = true
      and p.role = v_card.person_role
      and (
        (p.role = 'student' and p.approval_status = 'approved' and exists (
          select 1
          from public.student_profiles sp
          where sp.profile_id = p.id and sp.status = 'active'
        ))
        or p.role = 'instructor'
      )
  ) then
    raise exception 'The profile is no longer eligible for an official ID card.'
      using errcode = '55000';
  end if;

  update public.digital_id_cards
  set status = p_decision,
      reviewed_at = pg_catalog.now(),
      reviewed_by = v_actor_id,
      rejection_reason = case when p_decision = 'rejected' then v_reason else null end,
      updated_at = pg_catalog.now()
  where id = p_card_id
  returning * into v_updated;

  insert into public.digital_id_card_reviews (
    organisation_id, card_id, profile_id, actor_profile_id, actor_role,
    previous_status, new_status, reason
  )
  values (
    v_card.organisation_id, v_card.id, v_card.profile_id, v_actor_id,
    v_actor_role, v_card.status, p_decision,
    case when p_decision = 'rejected' then v_reason else null end
  );

  if p_decision = 'approved' and v_card.person_role = 'student' then
    perform private.issue_student_qr_credential(v_card.profile_id);
  end if;

  return v_updated;
end;
$function$;
