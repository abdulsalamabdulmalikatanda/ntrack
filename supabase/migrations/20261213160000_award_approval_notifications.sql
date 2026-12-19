-- In-app notifications for completed Section award calculations.
create table if not exists public.award_admin_notifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  recipient_profile_id uuid not null references public.profiles(id) on delete cascade,
  batch_id uuid not null references public.training_batches(id) on delete cascade,
  calculation_run_id uuid not null references public.award_calculation_runs(id) on delete cascade,
  title text not null,
  message text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz null,
  unique (recipient_profile_id, batch_id, calculation_run_id)
);

alter table public.award_admin_notifications enable row level security;
revoke all on public.award_admin_notifications from anon, public;
grant select, update on public.award_admin_notifications to authenticated;

drop policy if exists award_admin_notifications_read_own on public.award_admin_notifications;
create policy award_admin_notifications_read_own
on public.award_admin_notifications for select to authenticated
using (recipient_profile_id = (select auth.uid()));

drop policy if exists award_admin_notifications_mark_own_read on public.award_admin_notifications;
create policy award_admin_notifications_mark_own_read
on public.award_admin_notifications for update to authenticated
using (recipient_profile_id = (select auth.uid()))
with check (recipient_profile_id = (select auth.uid()));

-- Extend the existing automation function: notify active Admins and Super Admins
-- only after a calculation run has completed successfully. The unique key prevents repeats.
do $migration$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_catalog.pg_get_functiondef(
    'private.run_completed_section_awards(timestamp with time zone)'::regprocedure
  );
  v_old := E'      v_processed := v_processed + 1;';
  v_new := E'      insert into public.award_admin_notifications (\n        organisation_id, recipient_profile_id, batch_id, calculation_run_id, title, message\n      )\n      select v_section.organisation_id, p.id, v_section.id, v_run.calculation_run_id,\n        ''Section awards ready for approval'',\n        ''The top attendance award results for '' || tb.display_name || '' are ready for your review.''\n      from public.profiles p\n      join public.training_batches tb on tb.id = v_section.id\n      where p.organisation_id = v_section.organisation_id\n        and p.is_active = true and p.role in (''admin'', ''super_admin'')\n      on conflict (recipient_profile_id, batch_id, calculation_run_id) do nothing;\n\n      v_processed := v_processed + 1;';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Award automation success insertion point was not found.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);
  execute v_def;
end;
$migration$;
