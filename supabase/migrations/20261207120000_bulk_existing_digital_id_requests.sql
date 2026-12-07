-- Bulk-create pending digital ID requests for eligible existing students and instructors.
-- Admins are limited to their organisation; Super Admins have institution-wide scope.
begin;

create or replace function public.generate_missing_digital_id_requests()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_target record;
  v_created integer := 0;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  select lower(p.role), p.organisation_id
    into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_role not in ('admin', 'super_admin') then
    raise exception 'Only Admin or Super Admin can generate existing ID requests.' using errcode = '42501';
  end if;

  for v_target in
    select p.id
    from public.profiles p
    where p.is_active = true
      and lower(p.role) in ('student', 'instructor')
      and (v_actor_role = 'super_admin' or p.organisation_id = v_actor_org)
      and not exists (
        select 1 from public.digital_id_cards c where c.profile_id = p.id
      )
      and (
        (lower(p.role) = 'student'
          and p.approval_status = 'approved'
          and exists (
            select 1 from public.student_profiles sp
            where sp.profile_id = p.id
              and sp.organisation_id = p.organisation_id
              and sp.status = 'active'
              and sp.student_number is not null
              and pg_catalog.btrim(sp.student_number) <> ''
          ))
        or lower(p.role) = 'instructor'
      )
    order by p.created_at, p.id
  loop
    perform private.request_digital_id_card(v_target.id);
    v_created := v_created + 1;
  end loop;

  return pg_catalog.jsonb_build_object(
    'created', v_created,
    'message', case when v_created = 0
      then 'No eligible existing users were missing ID requests.'
      else 'Pending ID requests were created for eligible existing users.'
    end
  );
end;
$function$;

revoke all on function public.generate_missing_digital_id_requests() from public, anon;
grant execute on function public.generate_missing_digital_id_requests() to authenticated;

commit;
