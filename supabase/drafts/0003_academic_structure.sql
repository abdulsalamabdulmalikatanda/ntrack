-- OnTells Academy — Migration 0003: courses, training shifts and training batches
-- REVIEW DRAFT ONLY. Does not create batches or reassign existing students/instructors.
-- Existing classes remain intact as the legacy source and historical reference.

BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.course_code_seq') IS NULL THEN
    RAISE EXCEPTION 'Required public.course_code_seq is missing.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema='public'
      AND table_name IN ('courses','training_shifts','training_batches')
  ) THEN
    RAISE EXCEPTION 'One or more target academic tables already exist; inspect before proceeding.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.classes
    WHERE code IS NULL OR btrim(code)=''
  ) THEN
    RAISE EXCEPTION 'Legacy classes contain missing course codes; reconcile before migration.';
  END IF;
END;
$preflight$;

CREATE TABLE public.courses (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (btrim(name)<>''),
  code text NOT NULL CHECK (btrim(code)<>''),
  description text,
  capacity integer,
  is_active boolean NOT NULL DEFAULT true,
  legacy_class_id uuid UNIQUE REFERENCES public.classes(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT courses_capacity_positive CHECK (capacity IS NULL OR capacity > 0),
  CONSTRAINT courses_organisation_code_unique UNIQUE (organisation_id,code),
  CONSTRAINT courses_organisation_id_unique UNIQUE (organisation_id,id)
);

-- Each organisation owns its shift definitions. These are reusable operating
-- windows; they do not replace the actual timetable.
CREATE TABLE public.training_shifts (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (btrim(code)<>''),
  name text NOT NULL CHECK (btrim(name)<>''),
  start_time time NOT NULL,
  end_time time NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  is_system_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT training_shifts_time_order CHECK (start_time < end_time),
  CONSTRAINT training_shifts_organisation_code_unique UNIQUE (organisation_id,code),
  CONSTRAINT training_shifts_organisation_id_unique UNIQUE (organisation_id,id)
);

CREATE TABLE public.training_batches (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  course_id uuid NOT NULL,
  shift_id uuid NOT NULL,
  batch_code text NOT NULL CHECK (btrim(batch_code)<>''),
  name text NOT NULL CHECK (btrim(name)<>''),
  capacity integer,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','active','completed','archived')),
  start_date date,
  end_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT training_batches_capacity_positive CHECK (capacity IS NULL OR capacity > 0),
  CONSTRAINT training_batches_date_order CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  CONSTRAINT training_batches_organisation_code_unique UNIQUE (organisation_id,batch_code),
  CONSTRAINT training_batches_organisation_id_unique UNIQUE (organisation_id,id),
  CONSTRAINT training_batches_course_same_organisation
    FOREIGN KEY (organisation_id,course_id)
    REFERENCES public.courses(organisation_id,id) ON DELETE RESTRICT,
  CONSTRAINT training_batches_shift_same_organisation
    FOREIGN KEY (organisation_id,shift_id)
    REFERENCES public.training_shifts(organisation_id,id) ON DELETE RESTRICT
);

-- Preserve the existing 29 course-like records with their original UUIDs.
INSERT INTO public.courses (
  id,organisation_id,name,code,description,capacity,is_active,
  legacy_class_id,created_at,updated_at
)
SELECT
  c.id,c.organisation_id,c.name,c.code,c.description,c.capacity,c.is_active,
  c.id,c.created_at,c.updated_at
FROM public.classes AS c;

-- Seed reusable defaults for each organisation. No batches are created.
INSERT INTO public.training_shifts (
  organisation_id,code,name,start_time,end_time,is_active,is_system_default
)
SELECT o.id,shift.code,shift.name,shift.start_time,shift.end_time,true,true
FROM public.organisations AS o
CROSS JOIN (
  VALUES
    ('SHIFT-MORNING','Morning',TIME '09:00',TIME '12:00'),
    ('SHIFT-AFTERNOON','Afternoon',TIME '13:00',TIME '16:00'),
    ('SHIFT-EVENING','Evening',TIME '17:00',TIME '20:00')
) AS shift(code,name,start_time,end_time);

-- Generate codes for future courses using the existing sequence, with a fixed
-- search_path and no direct client execution grant.
CREATE OR REPLACE FUNCTION public.assign_course_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.code IS NULL OR btrim(NEW.code)='' THEN
    NEW.code := 'COURSE-' || pg_catalog.lpad(
      pg_catalog.nextval('public.course_code_seq'::regclass)::text,3,'0'
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_course_code() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER assign_course_code_before_insert
  BEFORE INSERT ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.assign_course_code();

-- No browser table access until the organisation-scoped policies in Migration 0007.
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_batches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.courses,public.training_shifts,public.training_batches
  FROM PUBLIC,anon,authenticated;
GRANT ALL PRIVILEGES ON TABLE public.courses,public.training_shifts,public.training_batches
  TO service_role;

CREATE INDEX courses_organisation_active_idx
  ON public.courses(organisation_id,is_active);
CREATE INDEX training_shifts_organisation_active_idx
  ON public.training_shifts(organisation_id,is_active);
CREATE INDEX training_batches_course_idx
  ON public.training_batches(organisation_id,course_id,status);
CREATE INDEX training_batches_shift_idx
  ON public.training_batches(organisation_id,shift_id,status);

COMMIT;

-- Expected initial state for the current project:
-- 29 courses copied from 29 classes with original UUIDs and legacy links;
-- 3 shift defaults for the OnTells organisation; 0 training batches.
-- Existing classes, enrolments, teacher assignments, timetable, sessions and
-- attendance remain unchanged. No enrolments or instructors are reassigned.
