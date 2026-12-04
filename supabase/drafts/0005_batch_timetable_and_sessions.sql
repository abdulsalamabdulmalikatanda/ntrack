-- OnTells Academy — Migration 0005: batch timetable and generated sessions
-- REVIEW DRAFT ONLY. Legacy timetable/class_sessions remain unchanged.
-- New sessions are generated from approved batch_timetable rows; no manual session creation.

BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.training_batches') IS NULL
     OR to_regclass('public.batch_enrollments') IS NULL
     OR to_regclass('public.batch_instructors') IS NULL THEN
    RAISE EXCEPTION 'Migration 0005 requires Migrations 0003 and 0004.';
  END IF;
  IF to_regclass('cron.job') IS NULL THEN
    RAISE EXCEPTION 'pg_cron job catalog is unavailable; configure scheduling separately.';
  END IF;
END;
$preflight$;

CREATE TABLE public.batch_timetable (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  late_after_minutes integer NOT NULL DEFAULT 15 CHECK (late_after_minutes BETWEEN 0 AND 180),
  closeout_minutes integer NOT NULL DEFAULT 15 CHECK (closeout_minutes BETWEEN 0 AND 60),
  effective_from date NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Lagos')::date,
  effective_to date,
  is_active boolean NOT NULL DEFAULT true,
  created_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_timetable_time_order CHECK (start_time < end_time),
  CONSTRAINT batch_timetable_date_order CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT batch_timetable_batch_same_organisation
    FOREIGN KEY (organisation_id,batch_id)
    REFERENCES public.training_batches(organisation_id,id) ON DELETE RESTRICT,
  CONSTRAINT batch_timetable_organisation_id_batch_unique UNIQUE (organisation_id,id,batch_id)
);

CREATE INDEX batch_timetable_active_day_idx
  ON public.batch_timetable(organisation_id,day_of_week,start_time)
  WHERE is_active=true;
CREATE INDEX batch_timetable_batch_active_idx
  ON public.batch_timetable(organisation_id,batch_id)
  WHERE is_active=true;

CREATE TABLE public.batch_sessions (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  timetable_id uuid NOT NULL,
  session_date date NOT NULL,
  timezone text NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  late_after_at timestamptz NOT NULL,
  finalize_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled','open','closed','finalized','cancelled')),
  opened_at timestamptz,
  closed_at timestamptz,
  finalized_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_sessions_time_order CHECK (starts_at < ends_at),
  CONSTRAINT batch_sessions_finalize_order CHECK (finalize_at >= ends_at),
  CONSTRAINT batch_sessions_timetable_same_batch
    FOREIGN KEY (organisation_id,timetable_id,batch_id)
    REFERENCES public.batch_timetable(organisation_id,id,batch_id) ON DELETE RESTRICT,
  CONSTRAINT batch_sessions_batch_same_organisation
    FOREIGN KEY (organisation_id,batch_id)
    REFERENCES public.training_batches(organisation_id,id) ON DELETE RESTRICT,
  CONSTRAINT batch_sessions_schedule_date_unique
    UNIQUE (organisation_id,batch_id,timetable_id,session_date)
);

CREATE INDEX batch_sessions_batch_date_idx
  ON public.batch_sessions(organisation_id,batch_id,session_date);
CREATE INDEX batch_sessions_status_start_idx
  ON public.batch_sessions(status,starts_at);
CREATE INDEX batch_sessions_student_roster_idx
  ON public.batch_sessions(organisation_id,session_date,status);

-- One scheduler call generates the next eight local calendar dates and moves
-- sessions through scheduled -> open -> closed -> finalized. Closed sessions
-- remain available for close-out for the configured 15-minute window.
CREATE OR REPLACE FUNCTION public.sync_batch_sessions()
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
BEGIN
  INSERT INTO public.batch_sessions (
    organisation_id,batch_id,timetable_id,session_date,timezone,
    start_time,end_time,starts_at,ends_at,late_after_at,finalize_at,status
  )
  SELECT
    t.organisation_id,t.batch_id,t.id,d.session_date,o.timezone,
    t.start_time,t.end_time,
    (d.session_date + t.start_time) AT TIME ZONE o.timezone,
    (d.session_date + t.end_time) AT TIME ZONE o.timezone,
    ((d.session_date + t.start_time) AT TIME ZONE o.timezone)
      + pg_catalog.make_interval(mins => t.late_after_minutes),
    ((d.session_date + t.end_time) AT TIME ZONE o.timezone)
      + pg_catalog.make_interval(mins => t.closeout_minutes),
    'scheduled'
  FROM public.batch_timetable AS t
  JOIN public.training_batches AS b
    ON b.id=t.batch_id AND b.organisation_id=t.organisation_id
  JOIN public.organisations AS o ON o.id=t.organisation_id
  CROSS JOIN LATERAL pg_catalog.generate_series(0,7) AS day_offset(value)
  CROSS JOIN LATERAL (
    SELECT ((v_now AT TIME ZONE o.timezone)::date + day_offset.value)::date AS session_date
  ) AS d
  WHERE t.is_active=true
    AND b.status='active'
    AND EXTRACT(DOW FROM d.session_date)::integer=t.day_of_week
    AND d.session_date >= GREATEST(t.effective_from,COALESCE(b.start_date,t.effective_from))
    AND (t.effective_to IS NULL OR d.session_date <= t.effective_to)
    AND (b.end_date IS NULL OR d.session_date <= b.end_date)
  ON CONFLICT (organisation_id,batch_id,timetable_id,session_date) DO NOTHING;

  -- Preserve history but cancel future sessions whose schedule/batch is no longer active.
  UPDATE public.batch_sessions AS s
  SET status='cancelled',
      cancelled_at=COALESCE(s.cancelled_at,v_now),
      cancellation_reason=COALESCE(s.cancellation_reason,'Batch or timetable is no longer active.'),
      updated_at=v_now
  FROM public.batch_timetable AS t
  JOIN public.training_batches AS b
    ON b.id=t.batch_id AND b.organisation_id=t.organisation_id
  WHERE s.timetable_id=t.id
    AND s.organisation_id=t.organisation_id
    AND s.batch_id=t.batch_id
    AND s.status='scheduled'
    AND s.starts_at>v_now
    AND (
      t.is_active=false OR b.status<>'active'
      OR (t.effective_to IS NOT NULL AND s.session_date>t.effective_to)
      OR (b.end_date IS NOT NULL AND s.session_date>b.end_date)
    );

  -- Open exactly at start; close at end; finalise after the close-out window.
  UPDATE public.batch_sessions AS s
  SET status=CASE
        WHEN v_now>=s.finalize_at THEN 'finalized'
        WHEN v_now>=s.ends_at THEN 'closed'
        WHEN v_now>=s.starts_at THEN 'open'
        ELSE 'scheduled'
      END,
      opened_at=CASE
        WHEN v_now>=s.starts_at THEN COALESCE(s.opened_at,s.starts_at)
        ELSE s.opened_at
      END,
      closed_at=CASE
        WHEN v_now>=s.ends_at THEN COALESCE(s.closed_at,s.ends_at)
        ELSE s.closed_at
      END,
      finalized_at=CASE
        WHEN v_now>=s.finalize_at THEN COALESCE(s.finalized_at,v_now)
        ELSE s.finalized_at
      END,
      updated_at=v_now
  WHERE s.status IN ('scheduled','open','closed')
    AND s.starts_at<=v_now
    AND s.status IS DISTINCT FROM CASE
      WHEN v_now>=s.finalize_at THEN 'finalized'
      WHEN v_now>=s.ends_at THEN 'closed'
      WHEN v_now>=s.starts_at THEN 'open'
      ELSE 'scheduled'
    END;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_batch_sessions() FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE public.batch_timetable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.batch_timetable,public.batch_sessions FROM PUBLIC,anon,authenticated;
GRANT ALL PRIVILEGES ON TABLE public.batch_timetable,public.batch_sessions TO service_role;

-- Keep the legacy sync_today_sessions job. Add a separate batch-based scheduler.
DO $cron$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname='ontells-sync-batch-sessions') THEN
    PERFORM cron.schedule(
      'ontells-sync-batch-sessions',
      '* * * * *',
      'SELECT public.sync_batch_sessions();'
    );
  END IF;
END;
$cron$;

COMMIT;

-- No legacy timetable or class_sessions rows are copied because their class IDs
-- cannot be safely mapped to future batches. Existing legacy scheduler is retained.
