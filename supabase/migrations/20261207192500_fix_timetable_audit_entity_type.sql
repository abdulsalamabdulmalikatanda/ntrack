do $migration$
declare
  fn record;
  definition text;
begin
  for fn in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private'
      and p.proname in ('manage_batch_timetable','manage_batch_timetable_v2')
  loop
    definition := pg_get_functiondef(fn.oid);
    definition := replace(definition, '''batch_timetable''', '''timetable''');
    execute definition;
  end loop;
end;
$migration$;
