-- Keep the support message timestamp helper callable only through its table trigger.
create or replace function public.touch_support_ticket_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.support_tickets
  set last_message_at = new.created_at,
      updated_at = pg_catalog.now()
  where id = new.ticket_id;
  return new;
end;
$$;

revoke all on function public.touch_support_ticket_message() from public, anon, authenticated;
