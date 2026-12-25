-- Workers report, supervisors diagnose (farm feedback, 21 Dec 2026).
--
-- Workers can't tell diseases apart, so a worker's problem report no longer names a problem
-- or opens a case: it is photos + how bad + a note, and it waits for the zone's supervisor.
-- The supervisor SORTS it — into one or more problems (one thing a worker sees can have
-- several causes) or "no problem found". Each problem opens a case exactly like
-- manager_open_case (026); a problem already live on the tree gets the report linked instead.
--
-- Work is directed in person and often done by several people, so a treatment/check names
-- everyone who did it: form_data.doers (the worker_multi_picker field, a list of worker ids;
-- read through log_doers()). Each named person gets one "job" (worker_jobs) — the existing
-- record counts (daily rollups, worker_stats) still count the person who entered the record.
--
-- Also the read models for the owner's Staff page (zone_problem_progress) and the Bloom page
-- (bloom_progress). Additive and re-runnable.

-- ---------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------
-- A report with no row here (and no case_id — the pre-042 kind) is NEW: waiting to be sorted.
CREATE TABLE IF NOT EXISTS public.problem_report_reviews (
  report_log_id UUID PRIMARY KEY REFERENCES public.task_logs(log_id) ON DELETE CASCADE,
  outcome       TEXT NOT NULL CHECK (outcome IN ('cases', 'no_problem')),
  actor         UUID NOT NULL REFERENCES public.users(id),
  at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  note          TEXT
);

-- Which cases a sorted report became or joined (one report → several cases; a report can
-- join a case that was already live).
CREATE TABLE IF NOT EXISTS public.problem_case_reports (
  case_id       UUID NOT NULL REFERENCES public.problem_cases(case_id) ON DELETE CASCADE,
  report_log_id UUID NOT NULL REFERENCES public.task_logs(log_id) ON DELETE CASCADE,
  PRIMARY KEY (case_id, report_log_id)
);
CREATE INDEX IF NOT EXISTS idx_problem_case_reports_report ON public.problem_case_reports(report_log_id);

ALTER TABLE public.problem_report_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.problem_case_reports ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'problem_report_reviews_read') THEN
    CREATE POLICY problem_report_reviews_read ON public.problem_report_reviews FOR SELECT TO authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'problem_case_reports_read') THEN
    CREATE POLICY problem_case_reports_read ON public.problem_case_reports FOR SELECT TO authenticated USING (TRUE);
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Who did the work
-- ---------------------------------------------------------------------------------
-- The people a treatment/check names in form_data.doers; the recorder when it names none
-- (older logs, zone-spray treatments).
CREATE OR REPLACE FUNCTION public.log_doers(p_form JSONB, p_recorder UUID)
RETURNS UUID[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_form->'doers') = 'array' AND jsonb_array_length(p_form->'doers') > 0
      THEN ARRAY(SELECT DISTINCT x::uuid FROM jsonb_array_elements_text(p_form->'doers') x
                 WHERE x ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    ELSE ARRAY[p_recorder]
  END
$$;

-- NULL when every named doer is an active worker row; else the invalid_doer error.
-- The list must not be empty when given (the form starts with the recorder ticked).
CREATE OR REPLACE FUNCTION public.check_doers(p_form JSONB)
RETURNS JSONB LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE
  v_raw JSONB := p_form->'doers';
BEGIN
  IF v_raw IS NULL OR jsonb_typeof(v_raw) = 'null' THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(v_raw) <> 'array' OR jsonb_array_length(v_raw) = 0 THEN
    RETURN jsonb_build_object('error', 'invalid_doer');
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(v_raw) x
    WHERE x !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR NOT EXISTS (SELECT 1 FROM public.workers w WHERE w.worker_id = x::uuid AND w.active)
  ) THEN
    RETURN jsonb_build_object('error', 'invalid_doer');
  END IF;
  RETURN NULL;
END
$$;

-- worker_jobs — problem treatments/checks each person was named on (one job per record per
-- person), all time and the last 30 / 90 Bangkok days. Small: problem work only.
CREATE OR REPLACE VIEW public.worker_jobs WITH (security_invoker = true) AS
SELECT d.worker_id,
  COUNT(*)::int AS jobs_total,
  COUNT(*) FILTER (WHERE (e.submitted_at AT TIME ZONE 'Asia/Bangkok')::date
                         >= (NOW() AT TIME ZONE 'Asia/Bangkok')::date - 30)::int AS jobs_30d,
  COUNT(*) FILTER (WHERE (e.submitted_at AT TIME ZONE 'Asia/Bangkok')::date
                         >= (NOW() AT TIME ZONE 'Asia/Bangkok')::date - 90)::int AS jobs_90d
FROM public.effective_task_logs e
CROSS JOIN LATERAL unnest(public.log_doers(e.form_data, e.worker_id)) AS d(worker_id)
WHERE e.task_type IN ('problem_treat', 'problem_check')
GROUP BY d.worker_id;

-- ---------------------------------------------------------------------------------
-- Sorting a report
-- ---------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.sort_problem_report(UUID, UUID, JSONB, TEXT); -- pre-release signature
-- p_problems: [{problem_type, severity 1–4}, …]; empty = "no problem found". All or nothing.
-- Lock order tree → report, like every case write. Returns {case_ids} or {error}.
-- New cases' plans start at p_at (default: now — the API never passes it; tests do).
CREATE OR REPLACE FUNCTION public.sort_problem_report(
  p_report UUID, p_actor UUID, p_problems JSONB, p_note TEXT DEFAULT NULL, p_at TIMESTAMPTZ DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_at    TIMESTAMPTZ := COALESCE(p_at, clock_timestamp());
  v_rep   public.task_logs;
  v_item  JSONB;
  v_type  TEXT;
  v_sev   INTEGER;
  v_case  UUID;
  v_cur   SMALLINT;
  v_r     JSONB;
  v_err   JSONB;
  v_seen  TEXT[] := '{}';
  v_cases JSONB := '[]'::jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_actor AND role <> 'worker') THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;
  SELECT * INTO v_rep FROM public.task_logs
  WHERE log_id = p_report AND correction_of_log_id IS NULL AND task_type = 'problem_report';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v_rep.tree_id FOR UPDATE;
  PERFORM 1 FROM public.task_logs WHERE log_id = p_report FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.effective_task_logs WHERE log_id = p_report) THEN
    RETURN jsonb_build_object('error', 'not_found'); -- voided
  END IF;
  IF v_rep.case_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.problem_report_reviews WHERE report_log_id = p_report) THEN
    RETURN jsonb_build_object('error', 'report_already_sorted');
  END IF;
  IF jsonb_typeof(p_problems) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('error', 'bad_request');
  END IF;

  BEGIN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_problems) LOOP
      v_type := v_item->>'problem_type';
      v_sev := CASE WHEN v_item->>'severity' ~ '^[1-4]$' THEN (v_item->>'severity')::int END;
      IF v_type IS NULL OR v_sev IS NULL OR v_type = ANY(v_seen) THEN
        v_err := jsonb_build_object('error', 'bad_request');
        RAISE EXCEPTION USING ERRCODE = 'PR002';
      END IF;
      v_seen := v_seen || v_type;

      SELECT case_id INTO v_case FROM public.problem_cases
      WHERE tree_id = v_rep.tree_id AND problem_type_id = v_type AND status IN ('open', 'ready_to_close');
      IF FOUND THEN
        -- Already live: link the report; raise the case's severity if the supervisor says worse.
        SELECT severity INTO v_cur FROM public.problem_case_state WHERE case_id = v_case;
        IF v_cur IS NULL OR v_sev > v_cur THEN
          INSERT INTO public.problem_case_actions (case_id, action, actor, at, severity, note)
          VALUES (v_case, 'set_severity', p_actor, v_at, v_sev, p_note);
        END IF;
      ELSE
        v_r := public.manager_open_case(v_rep.tree_id, v_type, v_sev, p_actor, p_note, v_at);
        IF v_r ? 'error' THEN
          v_err := v_r;
          RAISE EXCEPTION USING ERRCODE = 'PR002';
        END IF;
        v_case := (v_r->>'case_id')::uuid;
      END IF;
      INSERT INTO public.problem_case_reports (case_id, report_log_id) VALUES (v_case, p_report)
      ON CONFLICT DO NOTHING;
      v_cases := v_cases || to_jsonb(v_case);
    END LOOP;
  EXCEPTION WHEN SQLSTATE 'PR002' THEN
    RETURN v_err; -- the block's savepoint undoes the cases already opened
  END;

  INSERT INTO public.problem_report_reviews (report_log_id, outcome, actor, at, note)
  VALUES (p_report, CASE WHEN jsonb_array_length(p_problems) = 0 THEN 'no_problem' ELSE 'cases' END, p_actor, v_at, p_note);

  UPDATE public.alerts
  SET status = 'resolved',
      resolution_action_taken = CASE WHEN jsonb_array_length(p_problems) = 0 THEN 'report_no_problem' ELSE 'report_sorted' END,
      resolution_resolved_by = p_actor, resolution_resolved_at = NOW(), resolution_notes = p_note
  WHERE triggered_by_log_id = p_report AND subtype = 'problem_reported' AND status IN ('open', 'reviewed');

  RETURN jsonb_build_object('case_ids', v_cases);
END
$$;

-- New reports waiting to be sorted (security_invoker; APIs filter by the supervisor's scope).
CREATE OR REPLACE VIEW public.problem_report_inbox WITH (security_invoker = true) AS
SELECT e.log_id, e.tree_id, e.zone, e.side, e.worker_id, e.worker_name, e.submitted_at, e.form_data,
  CASE WHEN e.form_data->>'severity' ~ '^[1-4]$' THEN (e.form_data->>'severity')::smallint END AS severity
FROM public.task_logs r
JOIN public.effective_task_logs e ON e.log_id = r.log_id
JOIN public.trees t ON t.tree_id = r.tree_id AND t.status = 'active'
WHERE r.task_type = 'problem_report' AND r.correction_of_log_id IS NULL AND r.case_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.problem_report_reviews v WHERE v.report_log_id = r.log_id);

-- problem_case_reporters (035) also counts the reports a supervisor sorted into a case
-- (042 reports carry no case_id; problem_case_reports links them), so the Problems list's
-- "reported by N" stays right. Same columns, so 035's CREATE OR REPLACE still works.
CREATE OR REPLACE VIEW public.problem_case_reporters WITH (security_invoker = true) AS
SELECT x.case_id, COUNT(*)::int AS report_count, array_agg(DISTINCT x.worker_id) AS reporter_ids
FROM (
  SELECT l.case_id, l.log_id, l.worker_id FROM public.problem_case_logs l WHERE l.task_type = 'problem_report'
  UNION
  SELECT cr.case_id, e.log_id, e.worker_id
  FROM public.problem_case_reports cr JOIN public.effective_task_logs e ON e.log_id = cr.report_log_id
) x
GROUP BY x.case_id;

-- ---------------------------------------------------------------------------------
-- Staff page: each zone side's problem progress (owners + admins sum it per supervisor)
-- ---------------------------------------------------------------------------------
--   live           open + ready-to-close cases
--   new_reports    reports waiting to be sorted
--   overdue_visits overdue to-dos as visits (each treatment + one for any checks), like
--                  problem_case_list's overdue_count
--   on_time_30d / late_30d  plan steps logged by / after their due date (worker_problem_timeliness's rule)
--   closed_30d     cases closed in the last 30 Bangkok days
CREATE OR REPLACE VIEW public.zone_problem_progress WITH (security_invoker = true) AS
WITH sides AS (
  SELECT DISTINCT zone, side FROM public.trees WHERE status = 'active'
), today AS (SELECT (NOW() AT TIME ZONE 'Asia/Bangkok')::date AS day),
steps AS (
  SELECT t.zone, t.side,
         (l.submitted_at AT TIME ZONE 'Asia/Bangkok')::date AS done_on,
         (c.plan_started_at AT TIME ZONE 'Asia/Bangkok')::date + s.day_offset + s.grace_days AS due_on
  FROM public.problem_case_logs l
  JOIN public.problem_cases c ON c.case_id = l.case_id
  JOIN public.trees t ON t.tree_id = c.tree_id
  JOIN public.problem_steps s ON s.step_id = l.step_id
  CROSS JOIN today
  WHERE l.step_id IS NOT NULL AND l.submitted_at >= c.plan_started_at
    AND (l.submitted_at AT TIME ZONE 'Asia/Bangkok')::date >= today.day - 30
)
SELECT s.zone, s.side,
  (SELECT COUNT(*) FROM public.problem_cases c JOIN public.trees t ON t.tree_id = c.tree_id
   WHERE t.zone = s.zone AND t.side = s.side AND t.status = 'active'
     AND c.status IN ('open', 'ready_to_close'))::int AS live,
  (SELECT COUNT(*) FROM public.problem_report_inbox i WHERE i.zone = s.zone AND i.side = s.side)::int AS new_reports,
  (SELECT COALESCE(SUM(x.n), 0) FROM (
     SELECT (COUNT(*) FILTER (WHERE td.kind = 'treat')
             + CASE WHEN bool_or(td.kind = 'check') THEN 1 ELSE 0 END) AS n
     FROM public.case_todos td
     WHERE td.zone = s.zone AND td.side = s.side AND td.overdue
     GROUP BY td.case_id) x)::int AS overdue_visits,
  (SELECT COUNT(*) FROM steps st WHERE st.zone = s.zone AND st.side = s.side AND st.done_on <= st.due_on)::int AS on_time_30d,
  (SELECT COUNT(*) FROM steps st WHERE st.zone = s.zone AND st.side = s.side AND st.done_on > st.due_on)::int AS late_30d,
  (SELECT COUNT(*) FROM public.problem_cases c JOIN public.trees t ON t.tree_id = c.tree_id CROSS JOIN today
   WHERE t.zone = s.zone AND t.side = s.side AND c.status = 'closed'
     AND (c.closed_at AT TIME ZONE 'Asia/Bangkok')::date >= today.day - 30)::int AS closed_30d
FROM sides s;

-- ---------------------------------------------------------------------------------
-- Bloom page: how far along each zone side is
-- ---------------------------------------------------------------------------------
-- One row per zone side (p_sides = zone-side keys, NULL = all): trees and ribbon groups per
-- stage (the last recorded stage; a season with nothing recorded is at first bloom, a group
-- with nothing recorded is at its ribbon stage), trees with no open season, the harvest window
-- range of open groups, and the trees per stage for the tap-through list.
CREATE OR REPLACE FUNCTION public.bloom_progress(p_sides TEXT[] DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH active AS (
    SELECT tree_id, zone, side, row_num, position FROM public.trees
    WHERE status = 'active' AND (p_sides IS NULL OR zone || side = ANY(p_sides))
  ), gt AS MATERIALIZED (
    -- growth_targets once (≈50 ms): checking "has a season" against the view per tree re-ran
    -- it for every active tree — 4.5 s on dev's ~1,200 trees.
    SELECT g.tree_id, g.set_id, g.color, g.level, g.last_stage_id FROM public.growth_targets g
  ), tg AS (
    SELECT a.zone, a.side, a.tree_id, a.row_num, a.position, g.set_id, g.color, g.level,
      COALESCE(g.last_stage_id, CASE WHEN g.level = 'tree' THEN 'bloom' ELSE 'last_thinning' END) AS stage_id
    FROM gt g JOIN active a ON a.tree_id = g.tree_id
  ), per_stage AS (
    SELECT zone, side, stage_id,
      COUNT(*) FILTER (WHERE level = 'tree')::int AS trees,
      COUNT(*) FILTER (WHERE level = 'group')::int AS groups,
      jsonb_agg(jsonb_build_object('tree_id', tree_id, 'color', color, 'set_id', set_id)
                ORDER BY row_num, position, array_position(ARRAY['red', 'yellow', 'blue', 'white'], color::text)) AS items
    FROM tg GROUP BY zone, side, stage_id
  ), seasoned AS (
    SELECT DISTINCT tree_id FROM gt
  ), sides AS (
    SELECT a.zone, a.side, COUNT(*)::int AS trees, COUNT(*) FILTER (WHERE s.tree_id IS NULL)::int AS no_season
    FROM active a LEFT JOIN seasoned s ON s.tree_id = a.tree_id GROUP BY a.zone, a.side
  ), windows AS (
    SELECT a.zone, a.side, MIN(s.harvest_window_start) AS harvest_from, MAX(s.harvest_window_end) AS harvest_to
    FROM public.sets s JOIN active a ON a.tree_id = s.tree_id
    WHERE s.closed_at IS NULL GROUP BY a.zone, a.side
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'zone', s.zone, 'side', s.side, 'trees', s.trees, 'noSeason', s.no_season,
      'harvestFrom', w.harvest_from, 'harvestTo', w.harvest_to,
      'stages', COALESCE((SELECT jsonb_agg(jsonb_build_object('stage_id', p.stage_id, 'trees', p.trees,
                                                              'groups', p.groups, 'items', p.items))
                          FROM per_stage p WHERE p.zone = s.zone AND p.side = s.side), '[]'::jsonb))
    ORDER BY s.zone, s.side), '[]'::jsonb)
  FROM sides s LEFT JOIN windows w ON w.zone = s.zone AND w.side = s.side
$$;

REVOKE EXECUTE ON FUNCTION public.log_doers(JSONB, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_doers(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sort_problem_report(UUID, UUID, JSONB, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bloom_progress(TEXT[]) FROM PUBLIC, anon, authenticated;
