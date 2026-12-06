-- OnTells Academy account lifecycle repair
-- Draft migration only. Review and apply through the approved Supabase migration workflow.
-- This migration does not create or assign classes/courses; requested course details remain
-- as registration text until the course catalogue and enrolment workflow are implemented.

begin;

alter table public.profiles
  add column if not exists phone text,
  add column if not exists requested_program text,
  add column if not exists requested_course text,
  add column if not exists approval_status text not null default 'approved',
  add column if not exists approval_reviewed_at timestamptz,
  add column if not exists approval_reviewed_by uuid references public.profiles(id),
  add column if not exists approval_rejection_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_approval_status_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_approval_status_check
      check (approval_status in ('pending', 'approved', 'rejected'));
  end if;
end $$;

-- Reconcile only profiles with an unambiguous linked academic record.
update public.profiles p
set organisation_id = s.organisation_id,
    approval_status = 'approved'
from public.students s
where s.profile_id = p.id
  and p.role = 'student'
  and p.organisation_id is null;

update public.profiles p
set organisation_id = t.organisation_id,
    approval_status = 'approved'
from public.teachers t
where t.profile_id = p.id
  and p.role = 'teacher'
  and p.organisation_id is null;

-- Existing student profiles without a student record remain pending for staff review.
update public.profiles p
set approval_status = 'pending'
where p.role = 'student'
  and not exists (select 1 from public.students s where s.profile_id = p.id)
  and p.approval_status = 'approved';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_organisation_id uuid;
begin
  select min(id) into v_organisation_id
  from public.organisations
  where slug = 'ontells'
  having count(*) = 1;

  if v_organisation_id is null then
    raise exception 'OnTells Academy organisation is not configured';
  end if;

  insert into public.profiles (
    id, organisation_id, email, full_name, role, is_active,
    phone, requested_program, requested_course, approval_status
  )
  values (
    new.id,
    v_organisation_id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    'student',
    true,
    nullif(trim(new.raw_user_meta_data->>'phone'), ''),
    nullif(trim(new.raw_user_meta_data->>'program'), ''),
    nullif(trim(new.raw_user_meta_data->>'course'), ''),
    'pending'
  );

  return new;
end;
$function$;

create or replace function public.review_student_registration(
  p_student_profile_id uuid,
  p_reviewer_profile_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_reviewer public.profiles%rowtype;
  v_student public.profiles%rowtype;
  v_student_id uuid;
  v_student_number text;
  v_next_number integer;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception using errcode = '22023', message = 'Invalid review decision';
  end if;

  if p_decision = 'rejected'
     and (p_rejection_reason is null or length(trim(p_rejection_reason)) < 10
          or length(trim(p_rejection_reason)) > 500) then
    raise exception using errcode = '22023', message = 'A valid rejection reason is required';
  end if;

  select * into v_reviewer
  from public.profiles
  where id = p_reviewer_profile_id
  for share;

  if not found or v_reviewer.is_active is not true
     or v_reviewer.role not in ('admin', 'super_admin') then
    raise exception using errcode = '42501', message = 'Reviewer is not authorised';
  end if;

  select * into v_student
  from public.profiles
  where id = p_student_profile_id
  for update;

  if not found or v_student.role <> 'student' then
    raise exception using errcode = 'P0002', message = 'Student registration not found';
  end if;

  if v_student.approval_status <> 'pending' then
    raise exception using errcode = '55000', message = 'Registration is no longer pending';
  end if;

  if v_student.organisation_id is null then
    raise exception using errcode = '55000', message = 'Student registration has no organisation';
  end if;

  if v_reviewer.role = 'admin'
     and v_reviewer.organisation_id is distinct from v_student.organisation_id then
    raise exception using errcode = '42501', message = 'Reviewer cannot access this organisation';
  end if;

  if p_decision = 'approved' then
    if exists (select 1 from public.students where profile_id = p_student_profile_id) then
      raise exception using errcode = '23505', message = 'Student record already exists';
    end if;

    perform pg_advisory_xact_lock(hashtext(v_student.organisation_id::text));

    select coalesce(max(((regexp_match(
      student_number,
      '^ONT-' || to_char(current_date, 'YY') || '-([0-9]+)

    v_student_number := 'ONT-' || to_char(current_date, 'YY') || '-' || lpad(v_next_number::text, 3, '0');

    insert into public.students (
      profile_id, organisation_id, student_number, admission_date, is_active
    )
    values (
      p_student_profile_id, v_student.organisation_id, v_student_number, current_date, true
    )
    returning id into v_student_id;
  end if;

  update public.profiles
  set approval_status = p_decision,
      approval_reviewed_at = now(),
      approval_reviewed_by = p_reviewer_profile_id,
      approval_rejection_reason = case
        when p_decision = 'rejected' then trim(p_rejection_reason)
        else null
      end,
      updated_at = now()
  where id = p_student_profile_id;

  return jsonb_build_object('student_id', v_student_id);
end;
$function$;

-- The RPC is called by the authenticated, server-side review Edge Function using service role.
revoke all on function public.review_student_registration(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_student_registration(uuid, uuid, text, text) to service_role;

-- Profile reads are tenant-scoped. Profile changes go through trusted server-side workflows;
-- users may update only their own display name, avatar and phone.
drop policy if exists "Admins can view all profiles" on public.profiles;
drop policy if exists "Admins manage student profiles" on public.profiles;
drop policy if exists "Super admins manage all profiles" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Users can view own profile" on public.profiles;
drop policy if exists admins_all_profiles on public.profiles;
drop policy if exists own_profile on public.profiles;

create or replace function public.current_user_organisation_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $function$
  select organisation_id from public.profiles where id = auth.uid();
$function$;

revoke all on function public.current_user_organisation_id() from public;
grant execute on function public.current_user_organisation_id() to authenticated, service_role;

create policy profiles_read_scope
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or (
    current_user_role() = 'admin'
    and organisation_id = current_user_organisation_id()
  )
  or current_user_role() = 'super_admin'
);

create policy profiles_update_self
on public.profiles for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

revoke all on public.profiles from anon;
revoke insert, delete on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url, phone) on public.profiles to authenticated;

-- Remove unrestricted public/tenant-wide table policies and replace with read-only scoped access.
drop policy if exists admins_students on public.students;
drop policy if exists student_own on public.students;
create policy students_read_scope
on public.students for select to authenticated
using (
  profile_id = auth.uid()
  or (current_user_role() = 'admin' and organisation_id = current_user_organisation_id())
  or current_user_role() = 'super_admin'
);
revoke all on public.students from anon;
revoke insert, update, delete on public.students from authenticated;
grant select on public.students to authenticated;

drop policy if exists admins_teachers on public.teachers;
drop policy if exists "Admins can view teachers" on public.teachers;
drop policy if exists teacher_own on public.teachers;
create policy teachers_read_scope
on public.teachers for select to authenticated
using (
  profile_id = auth.uid()
  or (current_user_role() = 'admin' and organisation_id = current_user_organisation_id())
  or current_user_role() = 'super_admin'
);
revoke all on public.teachers from anon;
revoke insert, update, delete on public.teachers from authenticated;
grant select on public.teachers to authenticated;

commit;
))[1]::integer), 0) + 1
      into v_next_number
    from public.students
    where organisation_id = v_student.organisation_id;

    v_student_number := 'ONT-26-' || lpad(v_next_number::text, 3, '0');

    insert into public.students (
      profile_id, organisation_id, student_number, admission_date, is_active
    )
    values (
      p_student_profile_id, v_student.organisation_id, v_student_number, current_date, true
    )
    returning id into v_student_id;
  end if;

  update public.profiles
  set approval_status = p_decision,
      approval_reviewed_at = now(),
      approval_reviewed_by = p_reviewer_profile_id,
      approval_rejection_reason = case
        when p_decision = 'rejected' then trim(p_rejection_reason)
        else null
      end,
      updated_at = now()
  where id = p_student_profile_id;

  return jsonb_build_object('student_id', v_student_id);
end;
$function$;

-- The RPC is called by the authenticated, server-side review Edge Function using service role.
revoke all on function public.review_student_registration(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_student_registration(uuid, uuid, text, text) to service_role;

-- Profile reads are tenant-scoped. Profile changes go through trusted server-side workflows;
-- users may update only their own display name, avatar and phone.
drop policy if exists "Admins can view all profiles" on public.profiles;
drop policy if exists "Admins manage student profiles" on public.profiles;
drop policy if exists "Super admins manage all profiles" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Users can view own profile" on public.profiles;
drop policy if exists admins_all_profiles on public.profiles;
drop policy if exists own_profile on public.profiles;

create or replace function public.current_user_organisation_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $function$
  select organisation_id from public.profiles where id = auth.uid();
$function$;

revoke all on function public.current_user_organisation_id() from public;
grant execute on function public.current_user_organisation_id() to authenticated, service_role;

create policy profiles_read_scope
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or (
    current_user_role() = 'admin'
    and organisation_id = current_user_organisation_id()
  )
  or current_user_role() = 'super_admin'
);

create policy profiles_update_self
on public.profiles for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

revoke all on public.profiles from anon;
revoke insert, delete on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url, phone) on public.profiles to authenticated;

-- Remove unrestricted public/tenant-wide table policies and replace with read-only scoped access.
drop policy if exists admins_students on public.students;
drop policy if exists student_own on public.students;
create policy students_read_scope
on public.students for select to authenticated
using (
  profile_id = auth.uid()
  or (current_user_role() = 'admin' and organisation_id = current_user_organisation_id())
  or current_user_role() = 'super_admin'
);
revoke all on public.students from anon;
revoke insert, update, delete on public.students from authenticated;
grant select on public.students to authenticated;

drop policy if exists admins_teachers on public.teachers;
drop policy if exists "Admins can view teachers" on public.teachers;
drop policy if exists teacher_own on public.teachers;
create policy teachers_read_scope
on public.teachers for select to authenticated
using (
  profile_id = auth.uid()
  or (current_user_role() = 'admin' and organisation_id = current_user_organisation_id())
  or current_user_role() = 'super_admin'
);
revoke all on public.teachers from anon;
revoke insert, update, delete on public.teachers from authenticated;
grant select on public.teachers to authenticated;

commit;

    ))[1])::integer), 0) + 1
      into v_next_number
    from public.students
    where organisation_id = v_student.organisation_id;

    v_student_number := 'ONT-' || to_char(current_date, 'YY') || '-' || lpad(v_next_number::text, 3, '0');

    insert into public.students (
      profile_id, organisation_id, student_number, admission_date, is_active
    )
    values (
      p_student_profile_id, v_student.organisation_id, v_student_number, current_date, true
    )
    returning id into v_student_id;
  end if;

  update public.profiles
  set approval_status = p_decision,
      approval_reviewed_at = now(),
      approval_reviewed_by = p_reviewer_profile_id,
      approval_rejection_reason = case
        when p_decision = 'rejected' then trim(p_rejection_reason)
        else null
      end,
      updated_at = now()
  where id = p_student_profile_id;

  return jsonb_build_object('student_id', v_student_id);
end;
$function$;

-- The RPC is called by the authenticated, server-side review Edge Function using service role.
revoke all on function public.review_student_registration(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_student_registration(uuid, uuid, text, text) to service_role;

-- Profile reads are tenant-scoped. Profile changes go through trusted server-side workflows;
-- users may update only their own display name, avatar and phone.
drop policy if exists "Admins can view all profiles" on public.profiles;
drop policy if exists "Admins manage student profiles" on public.profiles;
drop policy if exists "Super admins manage all profiles" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Users can view own profile" on public.profiles;
drop policy if exists admins_all_profiles on public.profiles;
drop policy if exists own_profile on public.profiles;

create or replace function public.current_user_organisation_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $function$
  select organisation_id from public.profiles where id = auth.uid();
$function$;

revoke all on function public.current_user_organisation_id() from public;
grant execute on function public.current_user_organisation_id() to authenticated, service_role;

create policy profiles_read_scope
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or (
    current_user_role() = 'admin'
    and organisation_id = current_user_organisation_id()
  )
  or current_user_role() = 'super_admin'
);

create policy profiles_update_self
on public.profiles for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

revoke all on public.profiles from anon;
revoke insert, delete on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url, phone) on public.profiles to authenticated;

-- Remove unrestricted public/tenant-wide table policies and replace with read-only scoped access.
drop policy if exists admins_students on public.students;
drop policy if exists student_own on public.students;
create policy students_read_scope
on public.students for select to authenticated
using (
  profile_id = auth.uid()
  or (current_user_role() = 'admin' and organisation_id = current_user_organisation_id())
  or current_user_role() = 'super_admin'
);
revoke all on public.students from anon;
revoke insert, update, delete on public.students from authenticated;
grant select on public.students to authenticated;

drop policy if exists admins_teachers on public.teachers;
drop policy if exists "Admins can view teachers" on public.teachers;
drop policy if exists teacher_own on public.teachers;
create policy teachers_read_scope
on public.teachers for select to authenticated
using (
  profile_id = auth.uid()
  or (current_user_role() = 'admin' and organisation_id = current_user_organisation_id())
  or current_user_role() = 'super_admin'
);
revoke all on public.teachers from anon;
revoke insert, update, delete on public.teachers from authenticated;
grant select on public.teachers to authenticated;

commit;
))[1]::integer), 0) + 1
      into v_next_number
    from public.students
    where organisation_id = v_student.organisation_id;

    v_student_number := 'ONT-26-' || lpad(v_next_number::text, 3, '0');

    insert into public.students (
      profile_id, organisation_id, student_number, admission_date, is_active
    )
    values (
      p_student_profile_id, v_student.organisation_id, v_student_number, current_date, true
    )
    returning id into v_student_id;
  end if;

  update public.profiles
  set approval_status = p_decision,
      approval_reviewed_at = now(),
      approval_reviewed_by = p_reviewer_profile_id,
      approval_rejection_reason = case
        when p_decision = 'rejected' then trim(p_rejection_reason)
        else null
      end,
      updated_at = now()
  where id = p_student_profile_id;

  return jsonb_build_object('student_id', v_student_id);
end;
$function$;

-- The RPC is called by the authenticated, server-side review Edge Function using service role.
revoke all on function public.review_student_registration(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_student_registration(uuid, uuid, text, text) to service_role;

-- Profile reads are tenant-scoped. Profile changes go through trusted server-side workflows;
-- users may update only their own display name, avatar and phone.
drop policy if exists "Admins can view all profiles" on public.profiles;
drop policy if exists "Admins manage student profiles" on public.profiles;
drop policy if exists "Super admins manage all profiles" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Users can view own profile" on public.profiles;
drop policy if exists admins_all_profiles on public.profiles;
drop policy if exists own_profile on public.profiles;

create or replace function public.current_user_organisation_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $function$
  select organisation_id from public.profiles where id = auth.uid();
$function$;

revoke all on function public.current_user_organisation_id() from public;
grant execute on function public.current_user_organisation_id() to authenticated, service_role;

create policy profiles_read_scope
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or (
    current_user_role() = 'admin'
    and organisation_id = current_user_organisation_id()
  )
  or current_user_role() = 'super_admin'
);

create policy profiles_update_self
on public.profiles for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

revoke all on public.profiles from anon;
revoke insert, delete on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url, phone) on public.profiles to authenticated;

-- Remove unrestricted public/tenant-wide table policies and replace with read-only scoped access.
drop policy if exists admins_students on public.students;
drop policy if exists student_own on public.students;
create policy students_read_scope
on public.students for select to authenticated
using (
  profile_id = auth.uid()
  or (current_user_role() = 'admin' and organisation_id = current_user_organisation_id())
  or current_user_role() = 'super_admin'
);
revoke all on public.students from anon;
revoke insert, update, delete on public.students from authenticated;
grant select on public.students to authenticated;

drop policy if exists admins_teachers on public.teachers;
drop policy if exists "Admins can view teachers" on public.teachers;
drop policy if exists teacher_own on public.teachers;
create policy teachers_read_scope
on public.teachers for select to authenticated
using (
  profile_id = auth.uid()
  or (current_user_role() = 'admin' and organisation_id = current_user_organisation_id())
  or current_user_role() = 'super_admin'
);
revoke all on public.teachers from anon;
revoke insert, update, delete on public.teachers from authenticated;
grant select on public.teachers to authenticated;

commit;
