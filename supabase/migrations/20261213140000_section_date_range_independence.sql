-- Allow Sections to cross calendar-year boundaries while retaining their assigned Academic Year.
-- Award date windows follow the Section's actual dates, falling back to Academic Year dates only when unset.

do $migration$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_catalog.pg_get_functiondef(
    'private.manage_training_batch(text,uuid,uuid,uuid,uuid,text,text,integer,date,date,text,text)'::regprocedure
  );
  v_old := E"if (p_starts_on is not null and p_starts_on<v_period.starts_on) or (p_ends_on is not null and p_ends_on>v_period.ends_on) then\n      raise exception 'Section dates must fall within the selected academic period.' using errcode='22023';\n    end if;";
  if pg_catalog.position(v_old in v_def) = 0 then
    raise exception 'Expected Section date validation was not found; migration stopped without changing the function.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, '-- Section dates are independent of the assigned Academic Year.');
  execute v_def;

  v_def := pg_catalog.pg_get_functiondef(
    'public.calculate_section_attendance_awards(uuid,uuid)'::regprocedure
  );
  v_old := E'select ap.starts_on, ap.ends_on into v_from, v_through\n  from public.academic_periods ap\n  where ap.id = p_academic_period_id and ap.organisation_id = v_org;';
  v_new := E'select coalesce(tb.starts_on, ap.starts_on), coalesce(tb.ends_on, ap.ends_on)\n    into v_from, v_through\n  from public.academic_periods ap\n  join public.training_batches tb on tb.academic_period_id = ap.id and tb.organisation_id = ap.organisation_id\n  where ap.id = p_academic_period_id and ap.organisation_id = v_org and tb.id = p_batch_id;';
  if pg_catalog.position(v_old in v_def) = 0 then
    raise exception 'Expected award date-range query was not found; migration stopped without changing the function.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);
  execute v_def;
end;
$migration$;
