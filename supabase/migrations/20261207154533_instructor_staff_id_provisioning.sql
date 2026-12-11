-- Allocate an instructor's permanent staff number when their account is provisioned.
-- The digital ID card remains pending review; card approval does not control staff identity.

create unique index if not exists digital_id_cards_org_id_number_unique
  on public.digital_id_cards (organisation_id, id_number);

create or replace function public.provision_instructor_digital_id(
  p_profile_id uuid,
  p_preferred_id_number text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_target public.profiles%rowtype;
  v_existing_id text;
  v_id_number text;
  v_year smallint;
  v_sequence bigint;
begin
  select p.* into v_target
  from public.profiles p
  where p.id = p_profile_id
    and p.role = 'instructor'
    and p.is_active = true
  for update;

  if not found then
    raise exception 'An active instructor profile is required.' using errcode = 'P0002';
  end if;

  select c.id_number into v_existing_id
  from public.digital_id_cards c
  where c.profile_id = p_profile_id;

  if v_existing_id is not null then
    return v_existing_id;
  end if;

  if p_preferred_id_number is not null then
    if p_preferred_id_number !~ '^STF-[0-9]{2}-[0-9]{3,}$' then
      raise exception 'The existing staff ID has an invalid format.' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.digital_id_cards c
      where c.organisation_id = v_target.organisation_id
        and c.id_number = p_preferred_id_number
    ) then
      raise exception 'The staff ID is already assigned to another profile.' using errcode = '23505';
    end if;
    v_id_number := p_preferred_id_number;
  else
    v_year := (
      extract(year from pg_catalog.timezone(
        coalesce((select o.timezone from public.organisations o where o.id = v_target.organisation_id), 'UTC'),
        pg_catalog.now()
      ))::integer % 100
    )::smallint;

    insert into private.staff_id_counters (organisation_id, admission_year, last_value)
    values (v_target.organisation_id, v_year, 1)
    on conflict (organisation_id, admission_year)
    do update set last_value = private.staff_id_counters.last_value + 1
    returning last_value into v_sequence;

    v_id_number := 'STF-' || pg_catalog.lpad(v_year::text, 2, '0')
      || '-' || pg_catalog.lpad(v_sequence::text, 3, '0');
  end if;

  insert into public.digital_id_cards (
    organisation_id, profile_id, person_role, id_number, status
  ) values (
    v_target.organisation_id, p_profile_id, 'instructor', v_id_number, 'pending'
  );

  return v_id_number;
end;
$function$;

revoke all on function public.provision_instructor_digital_id(uuid, text) from public, anon, authenticated;
grant execute on function public.provision_instructor_digital_id(uuid, text) to service_role;
