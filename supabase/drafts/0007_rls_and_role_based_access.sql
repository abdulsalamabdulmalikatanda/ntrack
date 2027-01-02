-- OnTells Academy — Migration 0007: organisation-scoped role-based RLS
-- REVIEW DRAFT ONLY. Replaces legacy broad policies with explicit read policies.
-- Direct client writes remain disabled; trusted writes use reviewed Edge Functions/RPCs.

BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.courses') IS NULL
     OR to_regclass('public.training_batches') IS NULL
     OR to_regclass('public.batch_attendance') IS NULL THEN
    RAISE EXCEPTION 'Migration 0007 requires Migrations 0003 through 0006.';
  END IF;
END;
$preflight$;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA private TO authenticated,service_role;

-- SECURITY DEFINER helpers live in a non-exposed schema, use a fixed empty
-- search_path, and return only booleans needed by row policies.
CREATE OR REPLACE FUNCTION private.is_active_profile()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=(SELECT auth.uid()) AND p.is_active=true
  );
$function$;

CREATE OR REPLACE FUNCTION private.current_organisation_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT p.organisation_id FROM public.profiles p
  WHERE p.id=(SELECT auth.uid()) AND p.is_active=true
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION private.is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=(SELECT auth.uid()) AND p.role='super_admin' AND p.is_active=true
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_admin_for_org(p_organisation_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=(SELECT auth.uid()) AND p.is_active=true
      AND (
        p.role='super_admin'
        OR (p.role='admin' AND p.organisation_id=p_organisation_id AND p_organisation_id IS NOT NULL)
      )
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_approved_student()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=(SELECT auth.uid()) AND p.role='student'
      AND p.is_active=true AND p.approval_status='approved'
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_teacher_for_class(p_class_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.teachers t
    JOIN public.teacher_class_assignments a ON a.teacher_id=t.id
    WHERE t.profile_id=(SELECT auth.uid())
      AND t.is_active=true AND a.class_id=p_class_id
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_teacher_for_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.batch_enrollments be
    JOIN public.batch_instructors bi
      ON bi.organisation_id=be.organisation_id AND bi.batch_id=be.batch_id
    JOIN public.teachers t
      ON t.id=bi.teacher_id AND t.organisation_id=bi.organisation_id
    WHERE be.student_id=p_student_id AND be.status='active'
      AND bi.is_active=true AND t.is_active=true
      AND t.profile_id=(SELECT auth.uid())
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_student_for_class(p_class_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.enrollments e ON e.student_id=s.id
    JOIN public.profiles p ON p.id=s.profile_id
    WHERE p.id=(SELECT auth.uid()) AND p.is_active=true
      AND p.approval_status='approved' AND s.is_active=true
      AND e.class_id=p_class_id
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_teacher_for_batch(p_batch_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.teachers t
    JOIN public.batch_instructors bi
      ON bi.teacher_id=t.id AND bi.organisation_id=t.organisation_id
    WHERE t.profile_id=(SELECT auth.uid()) AND t.is_active=true
      AND bi.batch_id=p_batch_id AND bi.is_active=true
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_student_for_batch(p_batch_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.batch_enrollments be
      ON be.student_id=s.id AND be.organisation_id=s.organisation_id
    JOIN public.profiles p ON p.id=s.profile_id
    WHERE p.id=(SELECT auth.uid()) AND p.role='student'
      AND p.is_active=true AND p.approval_status='approved'
      AND s.is_active=true AND be.batch_id=p_batch_id AND be.status='active'
  );
$function$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC,anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO authenticated,service_role;

-- Remove every previous public policy. The old permissive policies combine
-- with new ones using OR, so they must not remain alongside scoped policies.
DO $drop_policies$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT schemaname,tablename,policyname
    FROM pg_policies
    WHERE schemaname='public'
  LOOP
    EXECUTE pg_catalog.format('DROP POLICY %I ON %I.%I',r.policyname,r.schemaname,r.tablename);
  END LOOP;
END;
$drop_policies$;

-- Enable RLS on every current public table, including all new academic tables.
DO $enable_rls$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p')
  LOOP
    EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',r.relname);
  END LOOP;
END;
$enable_rls$;

-- New tables are SELECT-only for authenticated clients. Writes remain backend-only.
GRANT SELECT ON TABLE
  public.courses,public.training_shifts,public.training_batches,
  public.batch_instructors,public.batch_enrollments,
  public.batch_timetable,public.batch_sessions,
  public.batch_attendance,public.batch_attendance_audit_logs
TO authenticated;

-- Profiles: a user can see their own profile; admins are organisation-scoped;
-- Super Admin can inspect profiles platform-wide.
CREATE POLICY profiles_read_self_or_admin ON public.profiles
FOR SELECT TO authenticated
USING (id=(SELECT auth.uid()) OR private.is_admin_for_org(organisation_id));

-- Organisation and settings visibility.
CREATE POLICY organisations_read_own ON public.organisations
FOR SELECT TO authenticated
USING (
  private.is_active_profile()
  AND (id=(SELECT private.current_organisation_id()) OR private.is_super_admin())
);
CREATE POLICY platform_settings_super_admin_read ON public.platform_settings
FOR SELECT TO authenticated
USING (private.is_super_admin());
CREATE POLICY school_settings_read_org ON public.school_settings
FOR SELECT TO authenticated
USING (private.is_active_profile() AND private.is_admin_for_org(organisation_id)
       OR (private.is_active_profile() AND organisation_id=(SELECT private.current_organisation_id())));
CREATE POLICY notification_preferences_read_admin ON public.notification_preferences
FOR SELECT TO authenticated
USING (private.is_admin_for_org(organisation_id));
CREATE POLICY notification_logs_read_admin ON public.notification_logs
FOR SELECT TO authenticated
USING (private.is_admin_for_org(organisation_id));
CREATE POLICY audit_logs_read_admin ON public.audit_logs
FOR SELECT TO authenticated
USING (private.is_admin_for_org(organisation_id));

-- Legacy course catalogue and relationships remain available only inside the
-- user's organisation and only to the relevant owner, instructor or admin.
CREATE POLICY classes_read_org ON public.classes
FOR SELECT TO authenticated
USING (
  private.is_active_profile()
  AND organisation_id=(SELECT private.current_organisation_id())
);
CREATE POLICY students_read_scoped ON public.students
FOR SELECT TO authenticated
USING (
  profile_id=(SELECT auth.uid())
  OR private.is_admin_for_org(organisation_id)
  OR private.is_teacher_for_student(id)
);
CREATE POLICY teachers_read_scoped ON public.teachers
FOR SELECT TO authenticated
USING (
  profile_id=(SELECT auth.uid())
  OR private.is_admin_for_org(organisation_id)
  OR EXISTS (
    SELECT 1 FROM public.batch_instructors bi
    WHERE bi.teacher_id=teachers.id AND bi.is_active=true
      AND private.is_student_for_batch(bi.batch_id)
  )
);
CREATE POLICY enrollments_read_scoped ON public.enrollments
FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.students s WHERE s.id=enrollments.student_id AND s.profile_id=(SELECT auth.uid()))
  OR private.is_admin_for_org((SELECT c.organisation_id FROM public.classes c WHERE c.id=enrollments.class_id))
  OR private.is_teacher_for_class(class_id)
);
CREATE POLICY teacher_class_assignments_read_scoped ON public.teacher_class_assignments
FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.teachers t WHERE t.id=teacher_class_assignments.teacher_id AND t.profile_id=(SELECT auth.uid()))
  OR private.is_admin_for_org((SELECT c.organisation_id FROM public.classes c WHERE c.id=teacher_class_assignments.class_id))
  OR private.is_student_for_class(class_id)
);
CREATE POLICY timetable_read_scoped ON public.timetable
FOR SELECT TO authenticated
USING (
  private.is_admin_for_org(organisation_id)
  OR private.is_teacher_for_class(class_id)
  OR private.is_student_for_class(class_id)
);
CREATE POLICY class_sessions_read_scoped ON public.class_sessions
FOR SELECT TO authenticated
USING (
  private.is_admin_for_org(organisation_id)
  OR private.is_teacher_for_class(class_id)
  OR private.is_student_for_class(class_id)
);
CREATE POLICY attendance_read_scoped ON public.attendance
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.class_sessions cs
    WHERE cs.id=attendance.session_id
      AND (
        private.is_admin_for_org(cs.organisation_id)
        OR EXISTS (SELECT 1 FROM public.students s WHERE s.id=attendance.student_id AND s.profile_id=(SELECT auth.uid()))
        OR private.is_teacher_for_class(cs.class_id)
      )
  )
);
CREATE POLICY attendance_audit_read_admin ON public.attendance_audit_logs
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.attendance a
    JOIN public.class_sessions cs ON cs.id=a.session_id
    WHERE a.id=attendance_audit_logs.attendance_id
      AND private.is_admin_for_org(cs.organisation_id)
  )
);
CREATE POLICY session_schedule_history_read_scoped ON public.session_schedule_history
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.class_sessions cs
    WHERE cs.id=session_schedule_history.session_id
      AND (
        private.is_admin_for_org(cs.organisation_id)
        OR private.is_teacher_for_class(cs.class_id)
        OR private.is_student_for_class(cs.class_id)
      )
  )
);

-- Student QR token values are intentionally not readable by authenticated clients.
-- QR validation is performed inside the restricted attendance RPC.

-- New academic structure: active users may browse their organisation's catalogue
-- (including pending students); batch rosters/sessions require approval/enrolment.
CREATE POLICY courses_read_org ON public.courses
FOR SELECT TO authenticated
USING (private.is_active_profile() AND organisation_id=(SELECT private.current_organisation_id()));
CREATE POLICY training_shifts_read_org ON public.training_shifts
FOR SELECT TO authenticated
USING (private.is_active_profile() AND organisation_id=(SELECT private.current_organisation_id()));
CREATE POLICY training_batches_read_scoped ON public.training_batches
FOR SELECT TO authenticated
USING (
  private.is_admin_for_org(organisation_id)
  OR private.is_teacher_for_batch(id)
  OR private.is_student_for_batch(id)
);
CREATE POLICY batch_instructors_read_scoped ON public.batch_instructors
FOR SELECT TO authenticated
USING (
  private.is_admin_for_org(organisation_id)
  OR private.is_teacher_for_batch(batch_id)
  OR private.is_student_for_batch(batch_id)
);
CREATE POLICY batch_enrollments_read_scoped ON public.batch_enrollments
FOR SELECT TO authenticated
USING (
  private.is_admin_for_org(organisation_id)
  OR EXISTS (SELECT 1 FROM public.students s WHERE s.id=batch_enrollments.student_id AND s.profile_id=(SELECT auth.uid()))
  OR private.is_teacher_for_batch(batch_id)
);
CREATE POLICY batch_timetable_read_scoped ON public.batch_timetable
FOR SELECT TO authenticated
USING (
  private.is_admin_for_org(organisation_id)
  OR private.is_teacher_for_batch(batch_id)
  OR private.is_student_for_batch(batch_id)
);
CREATE POLICY batch_sessions_read_scoped ON public.batch_sessions
FOR SELECT TO authenticated
USING (
  private.is_admin_for_org(organisation_id)
  OR private.is_teacher_for_batch(batch_id)
  OR private.is_student_for_batch(batch_id)
);
CREATE POLICY batch_attendance_read_scoped ON public.batch_attendance
FOR SELECT TO authenticated
USING (
  private.is_admin_for_org(organisation_id)
  OR EXISTS (SELECT 1 FROM public.students s WHERE s.id=batch_attendance.student_id AND s.profile_id=(SELECT auth.uid()))
  OR private.is_teacher_for_batch(batch_id)
);
CREATE POLICY batch_attendance_audit_read_admin ON public.batch_attendance_audit_logs
FOR SELECT TO authenticated
USING (private.is_admin_for_org(organisation_id));

COMMIT;

-- No client INSERT/UPDATE/DELETE policies are created. Migration 0001's
-- authenticated SELECT-only grants remain the direct-client baseline.
-- service_role remains the trusted write path for reviewed Edge Functions.
