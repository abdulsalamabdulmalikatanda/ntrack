-- Students do not need access to institution branch coordinates or geofence boundaries.
-- Attendance verification continues to use the private, server-side location records.
DROP FUNCTION IF EXISTS public.list_student_attendance_locations();
