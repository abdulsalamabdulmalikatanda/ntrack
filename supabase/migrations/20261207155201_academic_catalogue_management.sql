-- Secure live management for OnTels Academy programmes and courses.
-- Records are deactivated, not deleted, so linked academic history remains intact.

alter table public.audit_logs drop constraint if exists audit_logs_entity_type_check;
alter table public.audit_logs add constraint audit_logs_entity_type_check
  check (entity_type = any (array[
    'account_invitation','profile','student_registration','academic_period','programme','course',
    'batch','instructor_assignment','student_enrolment','timetable','attendance','certificate','device'
  ]));

drop policy if exists programmes_read_active_scoped on public.programmes;
create policy programmes_read_active_scoped
on public.programmes for select to authenticated
using (
  (organisation_id = (select private.current_organisation_id())
    and (
      is_active = true
      or exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid())
          and p.is_active = true
          and p.role in ('admin','super_admin')
      )
    ))
  or (select private.is_active_super_admin())
);

drop policy if exists courses_read_active_scoped on public.courses;
create policy courses_read_active_scoped
on public.courses for select to authenticated
using (
  (organisation_id = (select private.current_organisation_id())
    and (
      is_active = true
      or exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid())
          and p.is_active = true
          and p.role in ('admin','super_admin')
      )
    ))
  or (select private.is_active_super_admin())
);

create or replace function private.manage_academic_catalogue(
  p_action text,
  p_entity text,
  p_record_id uuid default null,
  p_name text default null,
  p_code text default null,
  p_description text default null,
  p_programme_id uuid default null,
  p_default_period_id uuid default null,
  p_duration_weeks integer default null,
  p_is_active boolean default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_record_id uuid;
  v_programme public.programmes%rowtype;
  v_course public.courses%rowtype;
  v_programme_name text;
  v_period_name text;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  select p.role, p.organisation_id into v_actor_role, v_actor_org
  from public.profiles p
  where p.id = v_actor_id and p.is_active = true;

  if v_actor_role not in ('admin','super_admin') or v_actor_org is null then
    raise exception 'An active institutional administrator is required.' using errcode = '42501';
  end if;
  if p_action not in ('create','update','set_status') or p_entity not in ('programme','course') then
    raise exception 'Unsupported academic catalogue operation.' using errcode = '22023';
  end if;

  if p_entity = 'programme' then
    if p_action in ('create','update') then
      if p_name is null or length(pg_catalog.btrim(p_name)) not between 2 and 160
        or p_code is null or p_code !~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$'
        or (p_description is not null and length(p_description) > 2000) then
        raise exception 'Enter a valid programme name, code and description.' using errcode = '22023';
      end if;
    end if;

    if p_action = 'create' then
      insert into public.programmes (organisation_id,name,code,description)
      values (v_actor_org,pg_catalog.btrim(p_name),pg_catalog.btrim(p_code),nullif(pg_catalog.btrim(p_description),''))
      returning id into v_record_id;
      insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
      values (v_actor_org,v_actor_id,v_actor_role,'programme.created','programme',v_record_id,
        pg_catalog.jsonb_build_object('name',pg_catalog.btrim(p_name),'code',pg_catalog.btrim(p_code)));
      return v_record_id;
    end if;

    select * into v_programme from public.programmes
    where id=p_record_id and organisation_id=v_actor_org for update;
    if not found then raise exception 'Programme not found.' using errcode = 'P0002'; end if;

    if p_action = 'update' then
      update public.programmes set name=pg_catalog.btrim(p_name),code=pg_catalog.btrim(p_code),
        description=nullif(pg_catalog.btrim(p_description),''),updated_at=pg_catalog.now()
      where id=p_record_id and organisation_id=v_actor_org;
      insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
      values (v_actor_org,v_actor_id,v_actor_role,'programme.updated','programme',p_record_id,
        pg_catalog.jsonb_build_object('name',pg_catalog.btrim(p_name),'code',pg_catalog.btrim(p_code)));
      return p_record_id;
    end if;

    if p_is_active is null then
      raise exception 'Choose whether the programme should be active.' using errcode = '22023';
    end if;
    if not p_is_active and exists (
      select 1 from public.courses c
      where c.organisation_id=v_actor_org and c.programme_id=p_record_id and c.is_active=true
    ) then
      raise exception 'Deactivate or move the active courses in this programme first.' using errcode = '55000';
    end if;
    update public.programmes set is_active=p_is_active,updated_at=pg_catalog.now()
    where id=p_record_id and organisation_id=v_actor_org;
    insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
    values (v_actor_org,v_actor_id,v_actor_role,'programme.status_changed','programme',p_record_id,
      pg_catalog.jsonb_build_object('is_active',p_is_active));
    return p_record_id;
  end if;

  if p_action in ('create','update') then
    if p_name is null or length(pg_catalog.btrim(p_name)) not between 2 and 160
      or p_code is null or p_code !~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$'
      or p_programme_id is null
      or (p_description is not null and length(p_description) > 2000)
      or (p_duration_weeks is not null and p_duration_weeks not between 1 and 520) then
      raise exception 'Enter a valid course title, code, programme and duration.' using errcode = '22023';
    end if;
    select name into v_programme_name from public.programmes
    where id=p_programme_id and organisation_id=v_actor_org and is_active=true;
    if v_programme_name is null then
      raise exception 'Choose an active programme in this institution.' using errcode = '22023';
    end if;
    if p_default_period_id is not null then
      select name into v_period_name from public.academic_periods
      where id=p_default_period_id and organisation_id=v_actor_org and status <> 'archived';
      if v_period_name is null then
        raise exception 'Choose a valid academic period in this institution.' using errcode = '22023';
      end if;
    end if;
  end if;

  if p_action = 'create' then
    insert into public.courses (
      organisation_id,programme_id,default_period_id,code,title,description,duration_weeks
    ) values (
      v_actor_org,p_programme_id,p_default_period_id,pg_catalog.btrim(p_code),
      pg_catalog.btrim(p_name),nullif(pg_catalog.btrim(p_description),''),p_duration_weeks
    ) returning id into v_record_id;
    insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
    values (v_actor_org,v_actor_id,v_actor_role,'course.created','course',v_record_id,
      pg_catalog.jsonb_build_object('title',pg_catalog.btrim(p_name),'code',pg_catalog.btrim(p_code),'programme_id',p_programme_id));
    return v_record_id;
  end if;

  select * into v_course from public.courses
  where id=p_record_id and organisation_id=v_actor_org for update;
  if not found then raise exception 'Course not found.' using errcode = 'P0002'; end if;

  if p_action = 'update' then
    update public.courses set programme_id=p_programme_id,default_period_id=p_default_period_id,
      code=pg_catalog.btrim(p_code),title=pg_catalog.btrim(p_name),
      description=nullif(pg_catalog.btrim(p_description),''),duration_weeks=p_duration_weeks,
      updated_at=pg_catalog.now()
    where id=p_record_id and organisation_id=v_actor_org;
    insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
    values (v_actor_org,v_actor_id,v_actor_role,'course.updated','course',p_record_id,
      pg_catalog.jsonb_build_object('title',pg_catalog.btrim(p_name),'code',pg_catalog.btrim(p_code),'programme_id',p_programme_id));
    return p_record_id;
  end if;

  if p_is_active is null then
    raise exception 'Choose whether the course should be active.' using errcode = '22023';
  end if;
  if p_is_active and not exists (
    select 1 from public.programmes p
    where p.id=v_course.programme_id and p.organisation_id=v_actor_org and p.is_active=true
  ) then
    raise exception 'Activate the course programme before reactivating this course.' using errcode = '55000';
  end if;
  update public.courses set is_active=p_is_active,updated_at=pg_catalog.now()
  where id=p_record_id and organisation_id=v_actor_org;
  insert into public.audit_logs (organisation_id,actor_profile_id,actor_role,action,entity_type,entity_id,metadata)
  values (v_actor_org,v_actor_id,v_actor_role,'course.status_changed','course',p_record_id,
    pg_catalog.jsonb_build_object('is_active',p_is_active));
  return p_record_id;
end;
$function$;

revoke all on function private.manage_academic_catalogue(text,text,uuid,text,text,text,uuid,uuid,integer,boolean) from public,anon,authenticated;
grant execute on function private.manage_academic_catalogue(text,text,uuid,text,text,text,uuid,uuid,integer,boolean) to service_role;

create or replace function public.manage_academic_catalogue(
  p_action text,
  p_entity text,
  p_record_id uuid default null,
  p_name text default null,
  p_code text default null,
  p_description text default null,
  p_programme_id uuid default null,
  p_default_period_id uuid default null,
  p_duration_weeks integer default null,
  p_is_active boolean default null
)
returns uuid
language sql
security definer
set search_path = ''
as $function$
  select private.manage_academic_catalogue(
    p_action,p_entity,p_record_id,p_name,p_code,p_description,
    p_programme_id,p_default_period_id,p_duration_weeks,p_is_active
  );
$function$;

revoke all on function public.manage_academic_catalogue(text,text,uuid,text,text,text,uuid,uuid,integer,boolean) from public,anon;
grant execute on function public.manage_academic_catalogue(text,text,uuid,text,text,text,uuid,uuid,integer,boolean) to authenticated;
