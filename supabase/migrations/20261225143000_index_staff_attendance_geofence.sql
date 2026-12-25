UPDATE public.organisation_staff_attendance_locations
SET address = 'Address not provided'
WHERE address IS NULL OR pg_catalog.btrim(address) = '';

ALTER TABLE public.organisation_staff_attendance_locations
  ALTER COLUMN address SET DEFAULT 'Address not provided',
  ALTER COLUMN address SET NOT NULL;

CREATE INDEX IF NOT EXISTS staff_session_attendance_location_idx
  ON public.staff_session_attendance_records (attendance_location_id)
  WHERE attendance_location_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
