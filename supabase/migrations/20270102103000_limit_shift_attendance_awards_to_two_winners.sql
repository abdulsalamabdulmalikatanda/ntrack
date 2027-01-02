-- Restrict shift-attendance awards to the top two students per shift.
-- Fully equal metrics are resolved deterministically by student profile ID so
-- the institution never issues more than two awards for a shift in a period.
do $migration$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.calculate_shift_attendance_awards(uuid)'::regprocedure)
  into v_definition;

  v_definition := replace(
    v_definition,
    'rank() over(partition by shift_id order by attendance_pct desc,on_time_pct desc,consistency_pct desc)::integer position',
    'row_number() over(partition by shift_id order by attendance_pct desc,on_time_pct desc,consistency_pct desc,student_profile_id)::integer position'
  );
  v_definition := replace(v_definition, 'r.position<=3', 'r.position<=2');

  if position('r.position<=2' in v_definition) = 0 then
    raise exception 'Could not safely update the award winner limit.';
  end if;

  execute v_definition;
end;
$migration$;
