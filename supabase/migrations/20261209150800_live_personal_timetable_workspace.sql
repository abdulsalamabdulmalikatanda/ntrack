create or replace function public.list_my_timetable()
returns table(
  id uuid,organisation_id uuid,batch_id uuid,title text,schedule_type text,weekday_numbers smallint[],
  one_time_date date,starts_on date,ends_on date,start_time time,end_time time,room text,meeting_url text,
  delivery_mode text,status text,instructor_profile_id uuid,section_name text,course_code text,course_title text,
  academic_period_name text,instructor_name text,timezone text,sessions jsonb
)
language plpgsql security definer set search_path=''
as $function$
declare v_actor uuid := (select auth.uid()); v_role text;
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('student','instructor') then
    raise exception 'Only active students and instructors can view a personal timetable.' using errcode='42501';
  end if;
  return query
  select bt.id,bt.organisation_id,bt.batch_id,bt.title,bt.schedule_type,bt.weekday_numbers,bt.one_time_date,bt.starts_on,bt.ends_on,
    bt.start_time,bt.end_time,bt.room,bt.meeting_url,bt.delivery_mode,bt.status,bt.instructor_profile_id,tb.display_name,c.code,c.title,
    ap.name,instructor.full_name,o.timezone,
    coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'session_date',s.session_date,'starts_at',s.starts_at,'ends_at',s.ends_at,'status',s.status) order by s.starts_at)
      from (select bs.id,bs.session_date,bs.starts_at,bs.ends_at,bs.status from public.batch_sessions bs
        where bs.timetable_id=bt.id and bs.session_date>=timezone(o.timezone,now())::date and bs.status<>'cancelled'
        order by bs.starts_at limit 3) s),'[]'::jsonb)
  from public.batch_timetables bt
  join public.training_batches tb on tb.id=bt.batch_id and tb.organisation_id=bt.organisation_id
  join public.courses c on c.id=tb.course_id and c.organisation_id=bt.organisation_id
  join public.organisations o on o.id=bt.organisation_id
  left join public.academic_periods ap on ap.id=tb.academic_period_id and ap.organisation_id=bt.organisation_id
  left join public.profiles instructor on instructor.id=bt.instructor_profile_id
  where bt.status='published' and (
    (v_role='student' and exists(select 1 from public.batch_enrolments e where e.organisation_id=bt.organisation_id and e.batch_id=bt.batch_id
      and e.student_profile_id=v_actor and e.status='active' and e.starts_on<=timezone(o.timezone,now())::date
      and (e.ends_on is null or e.ends_on>=timezone(o.timezone,now())::date)))
    or
    (v_role='instructor' and exists(select 1 from public.batch_instructors bi where bi.organisation_id=bt.organisation_id and bi.batch_id=bt.batch_id
      and bi.instructor_profile_id=v_actor and bi.status='active' and bi.starts_on<=timezone(o.timezone,now())::date
      and (bi.ends_on is null or bi.ends_on>=timezone(o.timezone,now())::date)))
  )
  order by bt.start_time,tb.display_name;
end;
$function$;
revoke all on function public.list_my_timetable() from public,anon;
grant execute on function public.list_my_timetable() to authenticated;