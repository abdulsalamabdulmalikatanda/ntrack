-- OnTels Academy — Timetable and class sessions (Draft 0005)
-- TARGET: clean project knnyitasoeenacazwiqx, after Drafts 0001–0004.
-- REVIEW DRAFT ONLY. Do not apply to the protected legacy N-Tels project.
-- Scheduling is stored in each organisation's timezone. The academy default is
-- Africa/Lagos. Session generation/state transitions are idempotent so a
-- trusted scheduler can safely invoke them repeatedly.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Timetable definitions
-- ---------------------------------------------------------------------------

CREATE TABLE public.batch_timetables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  schedule_type text NOT NULL
    CHECK (schedule_type IN ('weekly', 'one_time')),
  title text NOT NULL
    CHECK (length(btrim(title)) BETWEEN 2 AND 160),
  weekday_numbers smallint[],
  one_time_date date,
  starts_on date,
  ends_on date,
  start_time time NOT NULL,
  end_time time NOT NULL,
  room text,
  meeting_url text,
  closeout_minutes smallint NOT NULL DEFAULT 15
    CHECK (closeout_minutes BETWEEN 0 AND 240),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'paused', 'archived')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  published_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_timetables_org_id_unique UNIQUE (organisation_id, id),
  CONSTRAINT batch_timetables_org_id_batch_unique UNIQUE (organisation_id, id, batch_id),
  CONSTRAINT batch_timetables_batch_same_org_fk
    FOREIGN KEY (organisation_id, batch_id)
    REFERENCES public.training_batches (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT batch_timetables_clock_window_valid CHECK (end_time > start_time),
  CONSTRAINT batch_timetables_schedule_dates_valid CHECK (
    (
      schedule_type = 'weekly'
      AND weekday_numbers IS NOT NULL
      AND cardinality(weekday_numbers) BETWEEN 1 AND 7
      AND weekday_numbers <@ ARRAY[1,2,3,4,5,6,7]::smallint[]
      AND one_time_date IS NULL
      AND starts_on IS NOT NULL
      AND (ends_on IS NULL OR ends_on >= starts_on)
    )
    OR
    (
      schedule_type = 'one_time'
      AND weekday_numbers IS NULL
      AND one_time_date IS NOT NULL
      AND starts_on IS NULL
      AND ends_on IS NULL
    )
  ),
  CONSTRAINT batch_timetables_publish_fields_consistent CHECK (
    (status = 'published' AND published_at IS NOT NULL AND published_by IS NOT NULL)
    OR (status <> 'published')
  )
);

CREATE INDEX batch_timetables_batch_status_idx
  ON public.batch_timetables (organisation_id, batch_id, status);

CREATE INDEX batch_timetables_weekly_dates_idx
  ON public.batch_timetables (organisation_id, starts_on, ends_on)
  WHERE schedule_type = 'weekly';

CREATE TRIGGER batch_timetables_set_updated_at
  BEFORE UPDATE ON public.batch_timetables
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Dated class sessions
-- ---------------------------------------------------------------------------

CREATE TABLE public.batch_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL
    REFERENCES public.organisations(id) ON DELETE RESTRICT,
  timetable_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  session_date date NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  closeout_due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'open', 'closed', 'finalized', 'cancelled')),
  opened_at timestamptz,
  closed_at timestamptz,
  finalized_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_sessions_timetable_batch_same_org_fk
    FOREIGN KEY (organisation_id, timetable_id, batch_id)
    REFERENCES public.batch_timetables (organisation_id, id, batch_id) ON DELETE RESTRICT,
  CONSTRAINT batch_sessions_batch_same_org_fk
    FOREIGN KEY (organisation_id, batch_id)
    REFERENCES public.training_batches (organisation_id, id) ON DELETE RESTRICT,
  CONSTRAINT batch_sessions_timetable_date_unique UNIQUE (timetable_id, session_date),
  CONSTRAINT batch_sessions_times_valid CHECK (
    ends_at > starts_at AND closeout_due_at >= ends_at
  ),
  CONSTRAINT batch_sessions_open_time_consistent CHECK (
    status NOT IN ('open', 'closed', 'finalized') OR opened_at IS NOT NULL
  ),
  CONSTRAINT batch_sessions_close_time_consistent CHECK (
    status NOT IN ('closed', 'finalized') OR closed_at IS NOT NULL
  ),
  CONSTRAINT batch_sessions_finalized_time_consistent CHECK (
    status <> 'finalized' OR finalized_at IS NOT NULL
  ),
  CONSTRAINT batch_sessions_cancel_fields_consistent CHECK (
    (status = 'cancelled' AND cancelled_at IS NOT NULL
      AND nullif(pg_catalog.btrim(cancellation_reason), '') IS NOT NULL)
    OR
    (status <> 'cancelled' AND cancelled_at IS NULL AND cancellation_reason IS NULL)
  )
);

CREATE INDEX batch_sessions_batch_date_idx
  ON public.batch_sessions (organisation_id, batch_id, session_date);

CREATE INDEX batch_sessions_due_state_idx
  ON public.batch_sessions (status, starts_at, ends_at, closeout_due_at);

CREATE TRIGGER batch_sessions_set_updated_at
  BEFORE UPDATE ON public.batch_sessions
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Validate timetable ownership and schedule values
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.validate_batch_timetable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_role text;
  v_actor_org uuid;
  v_batch_status text;
  v_timezone text;
BEGIN
  SELECT o.timezone INTO v_timezone
  FROM public.organisations AS o
  WHERE o.id = NEW.organisation_id AND o.is_active = true;

  IF v_timezone IS NULL THEN
    RAISE EXCEPTION 'An active organisation and valid timezone are required.'
      USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names AS z
    WHERE z.name = v_timezone
  ) THEN
    RAISE EXCEPTION 'The organisation timezone is not recognised by PostgreSQL.'
      USING ERRCODE = '22023';
  END IF;

  SELECT b.status INTO v_batch_status
  FROM public.training_batches AS b
  WHERE b.id = NEW.batch_id
    AND b.organisation_id = NEW.organisation_id;

  IF v_batch_status NOT IN ('planned', 'active') THEN
    RAISE EXCEPTION 'Timetables can only be attached to planned or active batches.'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT p.role, p.organisation_id
      INTO v_actor_role, v_actor_org
    FROM public.profiles AS p
    WHERE p.id = NEW.created_by AND p.is_active = true;
  ELSIF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    SELECT p.role, p.organisation_id
      INTO v_actor_role, v_actor_org
    FROM public.profiles AS p
    WHERE p.id = NEW.created_by AND p.is_active = true;
  ELSE
    v_actor_role := 'admin';
    v_actor_org := NEW.organisation_id;
  END IF;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin')
     OR (v_actor_role = 'admin' AND v_actor_org IS DISTINCT FROM NEW.organisation_id) THEN
    RAISE EXCEPTION 'Only an authorised Admin or Super Admin can create or reassign a timetable.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.validate_batch_timetable()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER batch_timetables_validate
  BEFORE INSERT OR UPDATE OF organisation_id, batch_id, schedule_type,
    weekday_numbers, one_time_date, starts_on, ends_on, start_time, end_time,
    closeout_minutes, created_by
  ON public.batch_timetables
  FOR EACH ROW EXECUTE FUNCTION private.validate_batch_timetable();

-- ---------------------------------------------------------------------------
-- 4. Idempotent session generation
-- ---------------------------------------------------------------------------
-- The trusted scheduler calls this function in bounded date windows. The
-- unique timetable/date key makes retries safe. Only published schedules
-- produce sessions. One-time entries are generated on their exact date.

CREATE FUNCTION private.generate_batch_sessions(
  p_from_date date,
  p_through_date date,
  p_batch_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_inserted integer := 0;
BEGIN
  IF p_from_date IS NULL OR p_through_date IS NULL
     OR p_through_date < p_from_date
     OR p_through_date > p_from_date + 90 THEN
    RAISE EXCEPTION 'Provide a valid date range of no more than 90 days.'
      USING ERRCODE = '22023';
  END IF;

  WITH eligible AS (
    SELECT
      t.id AS timetable_id,
      t.organisation_id,
      t.batch_id,
      t.schedule_type,
      t.weekday_numbers,
      t.one_time_date,
      t.starts_on,
      t.ends_on,
      t.start_time,
      t.end_time,
      t.closeout_minutes,
      b.starts_on AS batch_starts_on,
      b.ends_on AS batch_ends_on,
      o.timezone
    FROM public.batch_timetables AS t
    JOIN public.organisations AS o ON o.id = t.organisation_id
    JOIN public.training_batches AS b
      ON b.id = t.batch_id AND b.organisation_id = t.organisation_id
    WHERE t.status = 'published'
      AND b.status = 'active'
      AND (p_batch_id IS NULL OR t.batch_id = p_batch_id)
  ),
  calendar AS (
    SELECT
      e.*,
      d.session_date
    FROM eligible AS e
    CROSS JOIN LATERAL (
      SELECT gs::date AS session_date
      FROM pg_catalog.generate_series(
        GREATEST(
          p_from_date,
          COALESCE(e.starts_on, p_from_date),
          COALESCE(e.batch_starts_on, p_from_date)
        )::timestamp,
        LEAST(
          p_through_date,
          COALESCE(e.ends_on, p_through_date),
          COALESCE(e.batch_ends_on, p_through_date)
        )::timestamp,
        interval '1 day'
      ) AS gs
      WHERE e.schedule_type = 'weekly'
        AND EXTRACT(ISODOW FROM gs)::smallint = ANY(e.weekday_numbers)

      UNION ALL

      SELECT e.one_time_date
      WHERE e.schedule_type = 'one_time'
        AND e.one_time_date BETWEEN p_from_date AND p_through_date
        AND (e.batch_starts_on IS NULL OR e.one_time_date >= e.batch_starts_on)
        AND (e.batch_ends_on IS NULL OR e.one_time_date <= e.batch_ends_on)
    ) AS d
  ),
  inserted AS (
    INSERT INTO public.batch_sessions (
      organisation_id, timetable_id, batch_id, session_date,
      starts_at, ends_at, closeout_due_at
    )
    SELECT
      c.organisation_id,
      c.timetable_id,
      c.batch_id,
      c.session_date,
      ((c.session_date + c.start_time) AT TIME ZONE c.timezone),
      ((c.session_date + c.end_time) AT TIME ZONE c.timezone),
      ((c.session_date + c.end_time) AT TIME ZONE c.timezone)
        + pg_catalog.make_interval(mins => c.closeout_minutes)
    FROM calendar AS c
    ON CONFLICT (timetable_id, session_date) DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Automatic session state transitions
-- ---------------------------------------------------------------------------
-- Invoke at least once per minute from a trusted scheduled Edge Function or
-- an approved scheduler. The operation is safe to retry. Attendance write
-- permissions and finalisation auditing are handled in Draft 0006.

CREATE FUNCTION private.refresh_batch_session_states(
  p_at timestamptz DEFAULT pg_catalog.now()
)
RETURNS TABLE (opened_count integer, closed_count integer, finalized_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF p_at IS NULL THEN
    RAISE EXCEPTION 'A valid timestamp is required.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.batch_sessions AS s
  SET status = 'finalized',
      finalized_at = p_at,
      opened_at = COALESCE(s.opened_at, s.starts_at),
      closed_at = COALESCE(s.closed_at, s.ends_at)
  WHERE s.status IN ('scheduled', 'open', 'closed')
    AND s.closeout_due_at <= p_at;

  GET DIAGNOSTICS finalized_count = ROW_COUNT;

  UPDATE public.batch_sessions AS s
  SET status = 'closed',
      closed_at = s.ends_at
  WHERE s.status = 'open'
    AND s.ends_at <= p_at
    AND s.closeout_due_at > p_at;

  GET DIAGNOSTICS closed_count = ROW_COUNT;

  UPDATE public.batch_sessions AS s
  SET status = 'open',
      opened_at = p_at
  WHERE s.status = 'scheduled'
    AND s.starts_at <= p_at
    AND s.ends_at > p_at;

  GET DIAGNOSTICS opened_count = ROW_COUNT;

  RETURN NEXT;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Trusted publish and pause operations
-- ---------------------------------------------------------------------------

CREATE FUNCTION private.publish_batch_timetable(p_timetable_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_timetable public.batch_timetables%ROWTYPE;
  v_inserted integer := 0;
  v_today date;
  v_timezone text;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  SELECT p.role, p.organisation_id INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only Admin or Super Admin can publish a timetable.'
      USING ERRCODE = '42501';
  END IF;

  SELECT t.* INTO v_timetable
  FROM public.batch_timetables AS t
  WHERE t.id = p_timetable_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Timetable entry not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_actor_role = 'admin' AND v_actor_org IS DISTINCT FROM v_timetable.organisation_id THEN
    RAISE EXCEPTION 'Admins can publish timetables only in their organisation.'
      USING ERRCODE = '42501';
  END IF;

  IF v_timetable.status NOT IN ('draft', 'paused') THEN
    RAISE EXCEPTION 'Only draft or paused timetable entries can be published.'
      USING ERRCODE = '55000';
  END IF;

  SELECT o.timezone INTO v_timezone
  FROM public.organisations AS o
  WHERE o.id = v_timetable.organisation_id;

  v_today := pg_catalog.timezone(v_timezone, pg_catalog.now())::date;

  UPDATE public.batch_timetables
  SET status = 'published',
      published_by = v_actor_id,
      published_at = pg_catalog.now()
  WHERE id = p_timetable_id;

  IF v_timetable.schedule_type = 'one_time' THEN
    IF v_timetable.one_time_date < v_today THEN
      RAISE EXCEPTION 'A one-time timetable cannot be published for a past date.'
        USING ERRCODE = '22023';
    END IF;
    v_inserted := private.generate_batch_sessions(
      v_timetable.one_time_date, v_timetable.one_time_date, v_timetable.batch_id
    );
  ELSE
    DECLARE
      v_from date := GREATEST(v_today, v_timetable.starts_on);
      v_through date := LEAST(v_today + 60, COALESCE(v_timetable.ends_on, v_today + 60));
    BEGIN
      IF v_from <= v_through THEN
        v_inserted := private.generate_batch_sessions(
          v_from, v_through, v_timetable.batch_id
        );
      END IF;
    END;
  END IF;

  RETURN v_inserted;
END;
$function$;

CREATE FUNCTION private.pause_batch_timetable(
  p_timetable_id uuid,
  p_reason text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_actor_role text;
  v_actor_org uuid;
  v_timetable public.batch_timetables%ROWTYPE;
  v_cancelled integer := 0;
  v_reason text := nullif(pg_catalog.btrim(p_reason), '');
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A reason is required to pause a timetable.' USING ERRCODE = '22023';
  END IF;

  SELECT p.role, p.organisation_id INTO v_actor_role, v_actor_org
  FROM public.profiles AS p
  WHERE p.id = v_actor_id AND p.is_active = true;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only Admin or Super Admin can pause a timetable.'
      USING ERRCODE = '42501';
  END IF;

  SELECT t.* INTO v_timetable
  FROM public.batch_timetables AS t
  WHERE t.id = p_timetable_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Timetable entry not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_actor_role = 'admin' AND v_actor_org IS DISTINCT FROM v_timetable.organisation_id THEN
    RAISE EXCEPTION 'Admins can pause timetables only in their organisation.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.batch_timetables
  SET status = 'paused'
  WHERE id = p_timetable_id
    AND status IN ('published', 'draft');

  UPDATE public.batch_sessions
  SET status = 'cancelled',
      cancelled_at = pg_catalog.now(),
      cancellation_reason = v_reason
  WHERE timetable_id = p_timetable_id
    AND status = 'scheduled'
    AND starts_at > pg_catalog.now();

  GET DIAGNOSTICS v_cancelled = ROW_COUNT;
  RETURN v_cancelled;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. RLS and browser read access
-- ---------------------------------------------------------------------------

ALTER TABLE public.batch_timetables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY batch_timetables_read_scoped
  ON public.batch_timetables FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.is_active = true
        AND (
          p.role = 'super_admin'
          OR (
            p.role = 'admin'
            AND p.organisation_id = batch_timetables.organisation_id
          )
          OR (
            p.role = 'instructor'
            AND batch_timetables.status = 'published'
            AND EXISTS (
              SELECT 1 FROM public.batch_instructors AS bi
              WHERE bi.organisation_id = batch_timetables.organisation_id
                AND bi.batch_id = batch_timetables.batch_id
                AND bi.instructor_profile_id = p.id
                AND bi.status = 'active'
                AND bi.starts_on <= pg_catalog.timezone(
                  (SELECT o.timezone FROM public.organisations AS o
                   WHERE o.id = batch_timetables.organisation_id),
                  pg_catalog.now()
                )::date
                AND (bi.ends_on IS NULL OR bi.ends_on >= pg_catalog.timezone(
                  (SELECT o.timezone FROM public.organisations AS o
                   WHERE o.id = batch_timetables.organisation_id),
                  pg_catalog.now()
                )::date)
            )
          )
          OR (
            p.role = 'student'
            AND batch_timetables.status = 'published'
            AND EXISTS (
              SELECT 1 FROM public.batch_enrolments AS e
              WHERE e.organisation_id = batch_timetables.organisation_id
                AND e.batch_id = batch_timetables.batch_id
                AND e.student_profile_id = p.id
                AND e.status = 'active'
                AND e.starts_on <= pg_catalog.timezone(
                  (SELECT o.timezone FROM public.organisations AS o
                   WHERE o.id = batch_timetables.organisation_id),
                  pg_catalog.now()
                )::date
                AND (e.ends_on IS NULL OR e.ends_on >= pg_catalog.timezone(
                  (SELECT o.timezone FROM public.organisations AS o
                   WHERE o.id = batch_timetables.organisation_id),
                  pg_catalog.now()
                )::date)
            )
          )
        )
    )
  );

CREATE POLICY batch_sessions_read_scoped
  ON public.batch_sessions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = (SELECT auth.uid())
        AND p.is_active = true
        AND (
          p.role = 'super_admin'
          OR (
            p.role = 'admin'
            AND p.organisation_id = batch_sessions.organisation_id
          )
          OR (
            p.role = 'instructor'
            AND EXISTS (
              SELECT 1 FROM public.batch_instructors AS bi
              WHERE bi.organisation_id = batch_sessions.organisation_id
                AND bi.batch_id = batch_sessions.batch_id
                AND bi.instructor_profile_id = p.id
                AND bi.status = 'active'
                AND bi.starts_on <= pg_catalog.timezone(
                  (SELECT o.timezone FROM public.organisations AS o
                   WHERE o.id = batch_sessions.organisation_id),
                  pg_catalog.now()
                )::date
                AND (bi.ends_on IS NULL OR bi.ends_on >= pg_catalog.timezone(
                  (SELECT o.timezone FROM public.organisations AS o
                   WHERE o.id = batch_sessions.organisation_id),
                  pg_catalog.now()
                )::date)
            )
          )
          OR (
            p.role = 'student'
            AND EXISTS (
              SELECT 1 FROM public.batch_enrolments AS e
              WHERE e.organisation_id = batch_sessions.organisation_id
                AND e.batch_id = batch_sessions.batch_id
                AND e.student_profile_id = p.id
                AND e.status = 'active'
                AND e.starts_on <= pg_catalog.timezone(
                  (SELECT o.timezone FROM public.organisations AS o
                   WHERE o.id = batch_sessions.organisation_id),
                  pg_catalog.now()
                )::date
                AND (e.ends_on IS NULL OR e.ends_on >= pg_catalog.timezone(
                  (SELECT o.timezone FROM public.organisations AS o
                   WHERE o.id = batch_sessions.organisation_id),
                  pg_catalog.now()
                )::date)
            )
          )
        )
    )
  );

REVOKE ALL ON TABLE public.batch_timetables, public.batch_sessions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.batch_timetables, public.batch_sessions
  TO authenticated;
GRANT ALL ON TABLE public.batch_timetables, public.batch_sessions
  TO service_role;

-- Internal scheduler functions are service-role only. Publish/pause operations
-- require an authenticated actor and perform role/organisation checks inside.
REVOKE ALL ON FUNCTION private.generate_batch_sessions(date, date, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.refresh_batch_session_states(timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.generate_batch_sessions(date, date, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION private.refresh_batch_session_states(timestamptz)
  TO service_role;

REVOKE ALL ON FUNCTION private.publish_batch_timetable(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.pause_batch_timetable(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.publish_batch_timetable(uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.pause_batch_timetable(uuid, text)
  TO authenticated, service_role;

COMMIT;

-- A trusted scheduler must:
-- 1) generate future sessions for a rolling window (e.g. next 60 days), and
-- 2) call refresh_batch_session_states at least once per minute.
-- No pg_cron extension or scheduler is enabled by this draft.
-- Actual scheduled invocation, monitoring and retries are configured later.
