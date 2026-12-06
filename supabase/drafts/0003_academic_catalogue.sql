-- OnTels Academy — Academic catalogue (Draft 0003)
-- TARGET: clean project knnyitasoeenacazwiqx, after Drafts 0001 and 0002.
-- REVIEW DRAFT ONLY. Do not apply to the protected legacy N-Tels project.
-- All catalogue data is organisation-scoped. Browser clients receive read-only
-- access to active catalogue rows; trusted backend workflows own all writes.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Programmes
-- ---------------------------------------------------------------------------

CREATE TABLE public.programmes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 160),
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$'),
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT programmes_org_id_id_unique UNIQUE (organisation_id, id),
  CONSTRAINT programmes_org_code_unique UNIQUE (organisation_id, code)
);

CREATE UNIQUE INDEX programmes_org_name_ci_unique
  ON public.programmes (organisation_id, pg_catalog.lower(pg_catalog.btrim(name)));

CREATE INDEX programmes_active_lookup_idx
  ON public.programmes (organisation_id, is_active, name);

CREATE TRIGGER programmes_set_updated_at
  BEFORE UPDATE ON public.programmes
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Academic/training periods
-- ---------------------------------------------------------------------------

CREATE TABLE public.academic_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$'),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'active', 'completed', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academic_period_dates_valid CHECK (ends_on >= starts_on),
  CONSTRAINT academic_periods_org_id_id_unique UNIQUE (organisation_id, id),
  CONSTRAINT academic_periods_org_code_unique UNIQUE (organisation_id, code)
);

CREATE UNIQUE INDEX academic_periods_org_name_ci_unique
  ON public.academic_periods (organisation_id, pg_catalog.lower(pg_catalog.btrim(name)));

CREATE INDEX academic_periods_active_lookup_idx
  ON public.academic_periods (organisation_id, status, starts_on, ends_on);

CREATE TRIGGER academic_periods_set_updated_at
  BEFORE UPDATE ON public.academic_periods
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Courses
-- ---------------------------------------------------------------------------

CREATE TABLE public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  programme_id uuid,
  default_period_id uuid,
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 160),
  description text,
  duration_weeks integer CHECK (duration_weeks IS NULL OR duration_weeks BETWEEN 1 AND 520),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT courses_org_id_id_unique UNIQUE (organisation_id, id),
  CONSTRAINT courses_org_code_unique UNIQUE (organisation_id, code),
  CONSTRAINT courses_programme_same_org_fk
    FOREIGN KEY (organisation_id, programme_id)
    REFERENCES public.programmes (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT courses_period_same_org_fk
    FOREIGN KEY (organisation_id, default_period_id)
    REFERENCES public.academic_periods (organisation_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX courses_org_title_ci_unique
  ON public.courses (organisation_id, pg_catalog.lower(pg_catalog.btrim(title)));

CREATE INDEX courses_active_lookup_idx
  ON public.courses (organisation_id, is_active, title);

CREATE TRIGGER courses_set_updated_at
  BEFORE UPDATE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Configurable training shifts
-- ---------------------------------------------------------------------------
-- Morning/Afternoon/Evening are seeded defaults, not hard-coded enum values.
-- Admins can later rename, reorder, deactivate or add shifts through trusted
-- management endpoints. Suggested times are display hints only; timetable
-- entries will remain authoritative for actual session times.

CREATE TABLE public.training_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 10000),
  suggested_start_time time,
  suggested_end_time time,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT training_shifts_org_id_id_unique UNIQUE (organisation_id, id),
  CONSTRAINT training_shifts_suggested_window_valid CHECK (
    (suggested_start_time IS NULL AND suggested_end_time IS NULL)
    OR (
      suggested_start_time IS NOT NULL
      AND suggested_end_time IS NOT NULL
      AND suggested_end_time > suggested_start_time
    )
  )
);

CREATE UNIQUE INDEX training_shifts_org_name_ci_unique
  ON public.training_shifts (organisation_id, pg_catalog.lower(pg_catalog.btrim(name)));

CREATE INDEX training_shifts_active_order_idx
  ON public.training_shifts (organisation_id, is_active, sort_order, name);

CREATE TRIGGER training_shifts_set_updated_at
  BEFORE UPDATE ON public.training_shifts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

INSERT INTO public.training_shifts (
  organisation_id, name, sort_order, suggested_start_time, suggested_end_time
)
SELECT o.id, s.name, s.sort_order, s.suggested_start_time, s.suggested_end_time
FROM public.organisations AS o
CROSS JOIN (
  VALUES
    ('Morning'::text, 10, '08:00'::time, '12:00'::time),
    ('Afternoon'::text, 20, '12:00'::time, '16:00'::time),
    ('Evening'::text, 30, '16:00'::time, '20:00'::time)
) AS s(name, sort_order, suggested_start_time, suggested_end_time)
WHERE o.slug = 'ontels-academy'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 5. Training batches
-- ---------------------------------------------------------------------------
-- A batch is a delivery group for one course in one period and one shift.
-- Batch times are not stored here; timetable records define actual times.
-- Instructor overlap is intentionally not constrained at catalogue level.

CREATE TABLE public.training_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  course_id uuid NOT NULL,
  academic_period_id uuid NOT NULL,
  shift_id uuid NOT NULL,
  batch_code text NOT NULL
    CHECK (batch_code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'),
  display_name text NOT NULL
    CHECK (length(btrim(display_name)) BETWEEN 2 AND 120),
  capacity integer CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 10000),
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'active', 'completed', 'cancelled', 'archived')),
  starts_on date,
  ends_on date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT training_batches_course_same_org_fk
    FOREIGN KEY (organisation_id, course_id)
    REFERENCES public.courses (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT training_batches_period_same_org_fk
    FOREIGN KEY (organisation_id, academic_period_id)
    REFERENCES public.academic_periods (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT training_batches_shift_same_org_fk
    FOREIGN KEY (organisation_id, shift_id)
    REFERENCES public.training_shifts (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT training_batches_dates_valid CHECK (
    starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on
  ),
  CONSTRAINT training_batches_org_code_unique
    UNIQUE (organisation_id, batch_code),
  CONSTRAINT training_batches_org_id_id_unique UNIQUE (organisation_id, id)
);

CREATE INDEX training_batches_course_period_idx
  ON public.training_batches (
    organisation_id, course_id, academic_period_id, status
  );

CREATE INDEX training_batches_shift_status_idx
  ON public.training_batches (organisation_id, shift_id, status);

CREATE TRIGGER training_batches_set_updated_at
  BEFORE UPDATE ON public.training_batches
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Normalised course selections for student registrations
-- ---------------------------------------------------------------------------
-- Keep the original signup text in student_registrations for audit/review.
-- The join table becomes the canonical catalogue-linked selection. Existing
-- names are linked only when exactly one active course matches within the
-- same organisation; ambiguous/unmatched names are left for staff resolution.

ALTER TABLE public.student_registrations
  ADD COLUMN programme_id uuid;

ALTER TABLE public.student_registrations
  ADD CONSTRAINT student_registrations_programme_same_org_fk
  FOREIGN KEY (organisation_id, programme_id)
  REFERENCES public.programmes (organisation_id, id) ON DELETE RESTRICT;

CREATE TABLE public.student_registration_courses (
  registration_id uuid NOT NULL,
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  course_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (registration_id, course_id),
  CONSTRAINT student_registration_courses_registration_same_org_fk
    FOREIGN KEY (organisation_id, registration_id)
    REFERENCES public.student_registrations (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT student_registration_courses_course_same_org_fk
    FOREIGN KEY (organisation_id, course_id)
    REFERENCES public.courses (organisation_id, id) ON DELETE RESTRICT
);

CREATE INDEX student_registration_courses_course_idx
  ON public.student_registration_courses (organisation_id, course_id);

ALTER TABLE public.student_registrations
  ADD CONSTRAINT student_registrations_org_id_id_unique
  UNIQUE (organisation_id, id);

INSERT INTO public.student_registration_courses (
  registration_id, organisation_id, course_id
)
SELECT r.id, r.organisation_id, matched.course_id
FROM public.student_registrations AS r
CROSS JOIN LATERAL pg_catalog.unnest(r.selected_course_names) AS course_name(value)
CROSS JOIN LATERAL (
  SELECT (pg_catalog.array_agg(c.id))[1] AS course_id
  FROM public.courses AS c
  WHERE c.organisation_id = r.organisation_id
    AND c.is_active = true
    AND pg_catalog.lower(pg_catalog.btrim(c.title))
        = pg_catalog.lower(pg_catalog.btrim(course_name.value))
  HAVING pg_catalog.count(*) = 1
) AS matched
WHERE matched.course_id IS NOT NULL
ON CONFLICT (registration_id, course_id) DO NOTHING;

UPDATE public.student_registrations AS r
SET programme_id = (
  SELECT p.id
  FROM public.programmes AS p
  WHERE p.organisation_id = r.organisation_id
    AND p.is_active = true
    AND pg_catalog.lower(pg_catalog.btrim(p.name))
        = pg_catalog.lower(pg_catalog.btrim(r.programme_name))
  LIMIT 1
)
WHERE r.programme_name IS NOT NULL
  AND (
    SELECT pg_catalog.count(*)
    FROM public.programmes AS p
    WHERE p.organisation_id = r.organisation_id
      AND p.is_active = true
      AND pg_catalog.lower(pg_catalog.btrim(p.name))
          = pg_catalog.lower(pg_catalog.btrim(r.programme_name))
  ) = 1;

-- ---------------------------------------------------------------------------
-- 7. Row-level security and browser read-only grants
-- ---------------------------------------------------------------------------

ALTER TABLE public.programmes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_registration_courses ENABLE ROW LEVEL SECURITY;

CREATE POLICY programmes_read_active_org
  ON public.programmes FOR SELECT TO authenticated
  USING (
    is_active = true
    AND organisation_id = (SELECT private.current_organisation_id())
  );

CREATE POLICY academic_periods_read_org
  ON public.academic_periods FOR SELECT TO authenticated
  USING (
    organisation_id = (SELECT private.current_organisation_id())
    AND status IN ('planned', 'active')
  );

CREATE POLICY courses_read_active_org
  ON public.courses FOR SELECT TO authenticated
  USING (
    is_active = true
    AND organisation_id = (SELECT private.current_organisation_id())
  );

CREATE POLICY training_shifts_read_active_org
  ON public.training_shifts FOR SELECT TO authenticated
  USING (
    is_active = true
    AND organisation_id = (SELECT private.current_organisation_id())
  );

CREATE POLICY training_batches_read_active_org
  ON public.training_batches FOR SELECT TO authenticated
  USING (
    status IN ('planned', 'active')
    AND organisation_id = (SELECT private.current_organisation_id())
  );

CREATE POLICY student_registration_courses_read_self
  ON public.student_registration_courses FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.student_registrations AS r
      WHERE r.id = registration_id
        AND r.profile_id = (SELECT auth.uid())
    )
  );

REVOKE ALL ON TABLE
  public.programmes,
  public.academic_periods,
  public.courses,
  public.training_shifts,
  public.training_batches,
  public.student_registration_courses
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.programmes,
  public.academic_periods,
  public.courses,
  public.training_shifts,
  public.training_batches,
  public.student_registration_courses
TO authenticated;

GRANT ALL ON TABLE
  public.programmes,
  public.academic_periods,
  public.courses,
  public.training_shifts,
  public.training_batches,
  public.student_registration_courses
TO service_role;

COMMIT;

-- No demo or seed courses/programmes/batches are invented here.
-- The only seed records are the three configurable default shift labels.
-- Admin catalogue management endpoints and instructor/student assignments
-- are introduced in later drafts.
