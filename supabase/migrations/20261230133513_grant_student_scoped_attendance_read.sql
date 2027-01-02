-- Allow authenticated students to read only their own attendance rows.
-- Existing RLS policy shift_attendance_records_read_scoped limits rows by profile and role.
GRANT SELECT ON TABLE public.shift_attendance_records TO authenticated;
