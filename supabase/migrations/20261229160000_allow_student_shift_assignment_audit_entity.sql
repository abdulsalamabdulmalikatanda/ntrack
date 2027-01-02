-- Allow shift assignment audit events in the existing audit log entity type constraint.
-- This keeps the existing audit categories and adds the new shift-based registration category.

ALTER TABLE public.audit_logs
  DROP CONSTRAINT audit_logs_entity_type_check;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_entity_type_check
  CHECK (
    entity_type = ANY (
      ARRAY[
        'account_invitation',
        'profile',
        'student_registration',
        'academic_period',
        'programme',
        'course',
        'batch',
        'instructor_assignment',
        'student_enrolment',
        'timetable',
        'class_session',
        'attendance',
        'certificate',
        'device',
        'organisation',
        'training_shift',
        'student_shift_assignment'
      ]::text[]
    )
  );
