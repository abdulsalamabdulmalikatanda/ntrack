-- OnTells Academy — Migration 0004: batch instructor assignments and student enrolments
-- REVIEW DRAFT ONLY. No legacy teacher assignments or student enrolments are copied.
-- Existing classes/enrollments/teacher_class_assignments remain untouched.

BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.training_batches') IS NULL
     OR to_regclass('public.courses') IS NULL
     OR to_regclass('public.training_shifts') IS NULL THEN
    RAISE EXCEPTION 'Migration 0004 requires Migration 0003 academic structure.';
  END IF;
  IF to_regclass('public.students') IS NULL OR to_regclass('public.teachers') IS NULL THEN
    RAISE EXCEPTION 'Existing students and teachers tables are required.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.students WHERE organisation_id IS NULL
  ) OR EXISTS (
    SELECT 1 FROM public.teachers WHERE organisation_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Student or teacher organisation mapping is incomplete; reconcile before adding composite relationships.';
  END IF;
END;
$preflight$;

-- Composite unique keys let PostgreSQL enforce tenant-consistent foreign keys.
ALTER TABLE public.students
  ADD CONSTRAINT students_organisation_id_id_unique UNIQUE (organisation_id,id);
ALTER TABLE public.teachers
  ADD CONSTRAINT teachers_organisation_id_id_unique UNIQUE (organisation_id,id);
ALTER TABLE public.training_batches
  ADD CONSTRAINT training_batches_organisation_id_id_course_unique UNIQUE (organisation_id,id,course_id);

CREATE TABLE public.batch_instructors (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  teacher_id uuid NOT NULL,
  assignment_role text NOT NULL DEFAULT 'assistant'
    CHECK (assignment_role IN ('lead','assistant')),
  is_active boolean NOT NULL DEFAULT true,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  assigned_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_instructors_active_end_consistency
    CHECK ((is_active AND ended_at IS NULL) OR (NOT is_active AND ended_at IS NOT NULL)),
  CONSTRAINT batch_instructors_batch_same_organisation
    FOREIGN KEY (organisation_id,batch_id)
    REFERENCES public.training_batches(organisation_id,id) ON DELETE RESTRICT,
  CONSTRAINT batch_instructors_teacher_same_organisation
    FOREIGN KEY (organisation_id,teacher_id)
    REFERENCES public.teachers(organisation_id,id) ON DELETE RESTRICT
);

-- A teacher may serve multiple batches, but only once in a given active batch.
CREATE UNIQUE INDEX batch_instructors_one_active_teacher_per_batch_idx
  ON public.batch_instructors(organisation_id,batch_id,teacher_id)
  WHERE is_active=true;

-- Exactly one active lead instructor per batch; assistants remain unrestricted.
CREATE UNIQUE INDEX batch_instructors_one_active_lead_per_batch_idx
  ON public.batch_instructors(organisation_id,batch_id)
  WHERE is_active=true AND assignment_role='lead';

CREATE INDEX batch_instructors_teacher_active_idx
  ON public.batch_instructors(organisation_id,teacher_id)
  WHERE is_active=true;

CREATE TABLE public.batch_enrollments (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  course_id uuid NOT NULL,
  student_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','completed','transferred','withdrawn')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  end_reason text,
  enrolled_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_enrollments_status_end_consistency
    CHECK ((status='active' AND ended_at IS NULL) OR (status<>'active' AND ended_at IS NOT NULL)),
  CONSTRAINT batch_enrollments_batch_course_same_organisation
    FOREIGN KEY (organisation_id,batch_id,course_id)
    REFERENCES public.training_batches(organisation_id,id,course_id) ON DELETE RESTRICT,
  CONSTRAINT batch_enrollments_student_same_organisation
    FOREIGN KEY (organisation_id,student_id)
    REFERENCES public.students(organisation_id,id) ON DELETE RESTRICT
);

-- A student may be active in only one batch of a given course at a time.
-- Different courses can be taken concurrently.
CREATE UNIQUE INDEX batch_enrollments_one_active_batch_per_course_idx
  ON public.batch_enrollments(organisation_id,student_id,course_id)
  WHERE status='active';

CREATE INDEX batch_enrollments_batch_status_idx
  ON public.batch_enrollments(organisation_id,batch_id,status);
CREATE INDEX batch_enrollments_student_history_idx
  ON public.batch_enrollments(organisation_id,student_id,enrolled_at DESC);

ALTER TABLE public.batch_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_enrollments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.batch_instructors,public.batch_enrollments
  FROM PUBLIC,anon,authenticated;
GRANT ALL PRIVILEGES ON TABLE public.batch_instructors,public.batch_enrollments
  TO service_role;

COMMIT;

-- No old enrollment or instructor-assignment records are automatically mapped.
-- Transfer is a backend transaction: end old active enrolment as 'transferred',
-- then insert the new active enrolment. Unique indexes prevent overlapping active
-- batches for the same student/course. Keep ended records permanently for history.
