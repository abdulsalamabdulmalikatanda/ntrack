-- Digital ID card request, approval and review history for OnTels Academy.
-- Prepared for review only. Do not apply until the migration is approved.
-- Student numbers and student QR credentials are reused from the existing identity workflow.
-- Staff numbers are allocated only for instructors; Admin and Super Admin do not receive ID cards.

begin;

create table if not exists private.staff_id_counters (
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  admission_year smallint not null check (admission_year between 0 and 99),
  last_value bigint not null check (last_value > 0),
  primary key (organisation_id, admission_year)
);

revoke all on table private.staff_id_counters from public, anon, authenticated;

create table if not exists public.digital_id_cards (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  organisation_id uuid not null,
  profile_id uuid not null,
  person_role text not null check (person_role in ('student', 'instructor')),
  id_number text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  requested_at timestamptz not null default pg_catalog.now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  rejection_reason text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint digital_id_cards_profile_org_fk
    foreign key (organisation_id, profile_id)
    references public.profiles(organisation_id, id) on delete cascade,
  constraint digital_id_cards_profile_unique unique (profile_id),
  constraint digital_id_cards_org_id_unique unique (organisation_id, id),
  constraint digital_id_cards_review_fields_check check (
    (status = 'pending' and reviewed_at is null and reviewed_by is null and rejection_reason is null)
    or (status = 'approved' and reviewed_at is not null and reviewed_by is not null and rejection_reason is null)
    or (status = 'rejected' and reviewed_at is not null and reviewed_by is not null
        and rejection_reason is not null and length(pg_catalog.btrim(rejection_reason)) between 10 and 500)
  )
);

create index if not exists digital_id_cards_org_status_idx
  on public.digital_id_cards (organisation_id, status, requested_at desc);

create table if not exists public.digital_id_card_reviews (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  organisation_id uuid not null,
  card_id uuid not null,
  profile_id uuid not null,
  actor_profile_id uuid not null references public.profiles(id),
  actor_role text not null check (actor_role in ('admin', 'super_admin')),
  previous_status text not null check (previous_status in ('pending', 'rejected')),
  new_status text not null check (new_status in ('approved', 'rejected')),
  reason text,
  created_at timestamptz not null default pg_catalog.now(),
  constraint digital_id_card_reviews_card_fk
    foreign key (organisation_id, card_id)
    references public.digital_id_cards(organisation_id, id) on delete cascade,
  constraint digital_id_card_reviews_profile_fk
    foreign key (organisation_id, profile_id)
    references public.profiles(organisation_id, id) on delete cascade,
  constraint digital_id_card_reviews_reason_check check (
    (new_status = 'approved' and reason is null)
    or (new_status = 'rejected' and reason is not null
        and length(pg_catalog.btrim(reason)) between 10 and 500)
  )
);

create index if not exists digital_id_card_reviews_card_created_idx
  on public.digital_id_card_reviews (card_id, created_at desc);

alter table public.digital_id_cards enable row level security;
alter table public.digital_id_card_reviews enable row level security;

drop policy if exists digital_id_cards_read_scoped on public.digital_id_cards;
create policy digital_id_cards_read_scoped
  on public.digital_id_cards
  for select to authenticated
  using (private.can_view_profile(profile_id));

drop policy if exists digital_id_card_reviews_read_scoped on public.digital_id_card_reviews;
create policy digital_id_card_reviews_read_scoped
  on public.digital_id_card_reviews
  for select to authenticated
  using (private.can_view_profile(profile_id));

revoke all on public.digital_id_cards from public, anon, authenticated;
revoke all on public.digital_id_card_reviews from public, anon, authenticated;
grant select on public.digital_id_cards to authenticated;
grant select on public.digital_id_card_reviews to authenticated;

create or replace function private.request_digital_id_card(p_profile_id uuid)
returns public.digital_id_cards
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_target public.profiles%rowtype;
  v_student_number text;
  v_id_number text;
  v_year smallint;
  v_sequence bigint;
  v_card public.digital_id_cards%rowtype;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  select p.role, p.organisation_id
    into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_role is null then
    raise exception 'An active account is required.' using errcode = '42501';
  end if;

  select p.* into v_target
  from public.profiles p
  where p.id = p_profile_id and p.is_active = true
  for update;

  if not found or v_target.role not in ('student', 'instructor') then
    raise exception 'An active student or instructor profile is required.' using errcode = 'P0002';
  end if;

  if not (
    v_actor_id = p_profile_id
    or (v_actor_role = 'admin' and v_actor_org = v_target.organisation_id)
    or v_actor_role = 'super_admin'
  ) then
    raise exception 'You cannot request this ID card.' using errcode = '42501';
  end if;

  if v_target.role = 'student' then
    if v_target.approval_status <> 'approved' then
      raise exception 'Student account approval is required before requesting an ID card.' using errcode = '55000';
    end if;

    select sp.student_number into v_student_number
    from public.student_profiles sp
    where sp.profile_id = p_profile_id
      and sp.organisation_id = v_target.organisation_id
      and sp.status = 'active';

    if v_student_number is null then
      raise exception 'An active student identity is required.' using errcode = '55000';
    end if;
    v_id_number := v_student_number;
  else
    v_year := (
      extract(year from pg_catalog.timezone(
        coalesce((select o.timezone from public.organisations o where o.id = v_target.organisation_id), 'UTC'),
        pg_catalog.now()
      ))::integer % 100
    )::smallint;

    select c.id_number into v_id_number
    from public.digital_id_cards c
    where c.profile_id = p_profile_id;

    if v_id_number is null then
      insert into private.staff_id_counters (organisation_id, admission_year, last_value)
      values (v_target.organisation_id, v_year, 1)
      on conflict (organisation_id, admission_year)
      do update set last_value = private.staff_id_counters.last_value + 1
      returning last_value into v_sequence;

      v_id_number := 'STF-' || pg_catalog.lpad(v_year::text, 2, '0')
        || '-' || pg_catalog.lpad(v_sequence::text, 3, '0');
    end if;
  end if;

  insert into public.digital_id_cards (
    organisation_id, profile_id, person_role, id_number, status
  )
  values (
    v_target.organisation_id, p_profile_id, v_target.role, v_id_number, 'pending'
  )
  on conflict (profile_id) do update
    set status = case
          when public.digital_id_cards.status = 'rejected' then 'pending'
          else public.digital_id_cards.status
        end,
        requested_at = case
          when public.digital_id_cards.status = 'rejected' then pg_catalog.now()
          else public.digital_id_cards.requested_at
        end,
        reviewed_at = case
          when public.digital_id_cards.status = 'rejected' then null
          else public.digital_id_cards.reviewed_at
        end,
        reviewed_by = case
          when public.digital_id_cards.status = 'rejected' then null
          else public.digital_id_cards.reviewed_by
        end,
        rejection_reason = case
          when public.digital_id_cards.status = 'rejected' then null
          else public.digital_id_cards.rejection_reason
        end,
        updated_at = pg_catalog.now()
  returning * into v_card;

  return v_card;
end;
$function$;

create or replace function public.request_digital_id_card(p_profile_id uuid)
returns public.digital_id_cards
language sql
security definer
set search_path = ''
as $function$
  select private.request_digital_id_card(p_profile_id);
$function$;

revoke all on function private.request_digital_id_card(uuid) from public, anon, authenticated;
revoke all on function public.request_digital_id_card(uuid) from public, anon;
grant execute on function public.request_digital_id_card(uuid) to authenticated;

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

  if p_decision = 'rejected' and (v_reason is null or length(v_reason) < 10 or length(v_reason) > 500) then
    raise exception 'A rejection reason between 10 and 500 characters is required.' using errcode = '22023';
  end if;

  if p_decision = 'approved' and p_reason is not null then
    raise exception 'Do not include a reason when approving.' using errcode = '22023';
  end if;

  select p.role, p.organisation_id into v_actor_role, v_actor_org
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
    raise exception 'Admin can review ID cards only in their organisation.' using errcode = '42501';
  end if;

  if v_card.status not in ('pending', 'rejected') then
    raise exception 'This ID card request has already been approved.' using errcode = '55000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_card.profile_id
      and p.is_active = true
      and p.role = v_card.person_role
      and (
        (p.role = 'student' and p.approval_status = 'approved'
          and exists (select 1 from public.student_profiles sp
            where sp.profile_id = p.id and sp.status = 'active'))
        or p.role = 'instructor'
      )
  ) then
    raise exception 'The profile is no longer eligible for an official ID card.' using errcode = '55000';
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
    v_card.organisation_id, v_card.id, v_card.profile_id, v_actor_id, v_actor_role,
    v_card.status, p_decision, case when p_decision = 'rejected' then v_reason else null end
  );

  return v_updated;
end;
$function$;

create or replace function public.review_digital_id_card(
  p_card_id uuid,
  p_decision text,
  p_reason text default null
)
returns public.digital_id_cards
language sql
security definer
set search_path = ''
as $function$
  select private.review_digital_id_card(p_card_id, p_decision, p_reason);
$function$;

revoke all on function private.review_digital_id_card(uuid, text, text) from public, anon, authenticated;
revoke all on function public.review_digital_id_card(uuid, text, text) from public, anon;
grant execute on function public.review_digital_id_card(uuid, text, text) to authenticated;

commit;
