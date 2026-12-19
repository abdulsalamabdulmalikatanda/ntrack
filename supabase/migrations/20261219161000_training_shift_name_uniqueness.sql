create unique index if not exists training_shifts_organisation_name_lower_uidx
on public.training_shifts (organisation_id, lower(name));