-- Tree problems: report → treat → follow-up checks → close. Plus the daily zone-watering
-- routine and optional to-do assignment.
--
-- A problem CASE is one problem (root rot, thrips…) on one tree. A worker opens it with a
-- problem_report log; treatment starts immediately (no approval — the crew lead is alerted).
-- The case's plan is the problem type's steps (problem_steps): treat steps and check steps
-- on fixed days after plan_started_at. Each step becomes a TO-DO, derived on read
-- (case_todos) — nothing about to-dos is stored. A worker's check can propose closing
-- ("ready to close", with a photo); only a manager (the crew lead's account) closes.
--
-- Logs belong to a case through task_logs.case_id / step_id (like harvests carry set_id).
-- Those are identity: set on the ROOT log only, never changed by a correction (correction
-- and void rows leave them NULL), so "the logs of a case" = roots with that case_id,
-- read through effective_task_logs.
--
-- Steps, problem types and products are reference DATA (supabase/seed/03_problems.sql) —
-- fixing a step's wording or products is a seed edit, never a code change.
--
-- Additive and re-runnable (IF NOT EXISTS / CREATE OR REPLACE). Runs after 018, so every
-- function here pins its own search_path.

-- ---------------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  product_id TEXT PRIMARY KEY,              -- the farm register's number: 'R46' = #46
  name_th TEXT NOT NULL,
  name_my TEXT NOT NULL,
  name_en TEXT NOT NULL,
  form TEXT NOT NULL CHECK (form IN ('liquid', 'powder', 'granule')),
  -- The label's rate, for reference only. The farm deferred its own mixing rates, so the
  -- app never prescribes a dose: workers record what they actually used.
  label_rate_th TEXT,
  label_rate_en TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.problem_types (
  problem_type_id TEXT PRIMARY KEY,         -- 'root_rot', 'thrips', … 'unknown'
  problem_group TEXT NOT NULL CHECK (problem_group IN ('disease', 'pest', 'soil_nutrient', 'other')),
  name_th TEXT NOT NULL,
  name_my TEXT NOT NULL,
  name_en TEXT NOT NULL,
  symptoms_th TEXT,
  symptoms_my TEXT,
  symptoms_en TEXT,
  close_criteria_th TEXT,
  close_criteria_my TEXT,
  close_criteria_en TEXT,
  icon TEXT NOT NULL DEFAULT '⚠️',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.problem_steps (
  step_id TEXT PRIMARY KEY,                 -- 'root_rot_w2'
  problem_type_id TEXT NOT NULL REFERENCES public.problem_types(problem_type_id),
  kind TEXT NOT NULL CHECK (kind IN ('treat', 'check')),
  -- Days after the plan started (0 = the day the problem was reported).
  day_offset INTEGER NOT NULL CHECK (day_offset >= 0),
  action_th TEXT NOT NULL,
  action_my TEXT NOT NULL,
  action_en TEXT NOT NULL,
  suggested_products TEXT[] NOT NULL DEFAULT '{}',  -- product_ids, checked by the seed
  -- TRUE once the farm has confirmed the step; others show a "draft" badge.
  confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
-- Days allowed after day_offset before the step counts as overdue (T-107; the seed sets it).
ALTER TABLE public.problem_steps ADD COLUMN IF NOT EXISTS grace_days INTEGER NOT NULL DEFAULT 0 CHECK (grace_days >= 0);
CREATE INDEX IF NOT EXISTS idx_problem_steps_type ON public.problem_steps(problem_type_id, day_offset);

-- ---------------------------------------------------------------------------------
-- Cases
-- ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.problem_cases (
  case_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id TEXT NOT NULL REFERENCES public.trees(tree_id),
  -- Current diagnosis. A manager may change it (e.g. from 'unknown'); the history is in
  -- problem_case_actions.
  problem_type_id TEXT NOT NULL REFERENCES public.problem_types(problem_type_id),
  report_log_id UUID UNIQUE,               -- FK added below (task_logs → cases → task_logs)
  opened_at TIMESTAMPTZ NOT NULL,
  -- Day 0 of the plan. "Extend plan" moves it to today, restarting the to-dos.
  plan_started_at TIMESTAMPTZ NOT NULL,
  -- open → ready_to_close (a worker's check proposed it) → closed (manager).
  -- voided: the report was retracted before anything else was logged on the case.
  -- sync_case() is the only writer, except a manager's close/reopen.
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ready_to_close', 'closed', 'voided')),
  closed_at TIMESTAMPTZ,
  closed_by UUID REFERENCES public.users(id),
  close_photo_url TEXT,
  close_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One live case per problem per tree (like one open set per ribbon colour), so a
-- treatment or check always maps to exactly one case.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_problem_cases_live
  ON public.problem_cases(tree_id, problem_type_id) WHERE status IN ('open', 'ready_to_close');
CREATE INDEX IF NOT EXISTS idx_problem_cases_live ON public.problem_cases(status) WHERE status IN ('open', 'ready_to_close');
CREATE INDEX IF NOT EXISTS idx_problem_cases_tree ON public.problem_cases(tree_id);

-- A manager's actions on a case — the audit trail for severity, diagnosis, extend, close.
CREATE TABLE IF NOT EXISTS public.problem_case_actions (
  action_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.problem_cases(case_id),
  -- 'open': a manager opened the case without a worker's report (026 manager_open_case).
  action TEXT NOT NULL CHECK (action IN ('open', 'set_severity', 'set_problem_type', 'extend', 'close', 'reopen')),
  actor UUID NOT NULL REFERENCES public.users(id),
  at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  severity SMALLINT CHECK (severity BETWEEN 1 AND 4),
  problem_type_id TEXT REFERENCES public.problem_types(problem_type_id),
  photo_url TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_problem_case_actions_case ON public.problem_case_actions(case_id, at);

ALTER TABLE public.task_logs ADD COLUMN IF NOT EXISTS case_id UUID REFERENCES public.problem_cases(case_id);
ALTER TABLE public.task_logs ADD COLUMN IF NOT EXISTS step_id TEXT REFERENCES public.problem_steps(step_id);
CREATE INDEX IF NOT EXISTS idx_task_logs_case ON public.task_logs(case_id, submitted_at) WHERE case_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_problem_cases_report_log') THEN
    ALTER TABLE public.problem_cases
      ADD CONSTRAINT fk_problem_cases_report_log FOREIGN KEY (report_log_id) REFERENCES public.task_logs(log_id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Zone routines (daily watering) and optional to-do assignment
-- ---------------------------------------------------------------------------------
-- Zone work has no tree and no QR, so it is not a task_log. One row per zone per routine
-- per Bangkok day: whoever does it first logs it, and it shows as done for everyone.
CREATE TABLE IF NOT EXISTS public.zone_routine_logs (
  routine_log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone TEXT NOT NULL,
  side TEXT NOT NULL,
  routine TEXT NOT NULL CHECK (routine IN ('watering')),
  day DATE NOT NULL,
  worker_id UUID NOT NULL REFERENCES public.workers(worker_id),
  duration_minutes INTEGER CHECK (duration_minutes BETWEEN 0 AND 600),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (zone, side, routine, day)
);

-- To-dos are open to every worker; a manager MAY assign one to a worker, and it then shows
-- at the top of that worker's list. Keyed by the derived to-do's key:
--   case:<case_id>:<step_id>   |   zone:<zone>:<side>:watering:<YYYY-MM-DD>
CREATE TABLE IF NOT EXISTS public.todo_assignments (
  todo_key TEXT PRIMARY KEY,
  worker_id UUID NOT NULL REFERENCES public.workers(worker_id),
  assigned_by UUID NOT NULL REFERENCES public.users(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_todo_assignments_worker ON public.todo_assignments(worker_id);
-- A whole problem case assigned to one worker (owner, Dec 2026: "the whole problem, not a
-- worker per task"). Every to-do of the case — plan steps and the rolling follow-ups — then
-- tops that worker's /today; anyone may still do them. Here, not in 036, because the 025
-- view reads it; 036 moves the old per-to-do assignments over. Cascades: an assignment
-- means nothing without its case or worker (test cleanup deletes both).
CREATE TABLE IF NOT EXISTS public.problem_case_assignments (
  case_id UUID PRIMARY KEY REFERENCES public.problem_cases(case_id) ON DELETE CASCADE,
  worker_id UUID NOT NULL REFERENCES public.workers(worker_id) ON DELETE CASCADE,
  assigned_by UUID NOT NULL REFERENCES public.users(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_problem_case_assignments_worker ON public.problem_case_assignments(worker_id);

-- ---------------------------------------------------------------------------------
-- RLS — defense in depth (the app reads and writes through the service role).
-- ---------------------------------------------------------------------------------
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.problem_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.problem_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.problem_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.problem_case_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zone_routine_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.todo_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.problem_case_assignments ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'products' AND policyname = 'products_read') THEN
    CREATE POLICY products_read ON public.products FOR SELECT TO authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'problem_types' AND policyname = 'problem_types_read') THEN
    CREATE POLICY problem_types_read ON public.problem_types FOR SELECT TO authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'problem_steps' AND policyname = 'problem_steps_read') THEN
    CREATE POLICY problem_steps_read ON public.problem_steps FOR SELECT TO authenticated USING (TRUE);
  END IF;
  -- Cases and routines are farm-wide work lists: every signed-in user may read them.
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'problem_cases' AND policyname = 'problem_cases_read') THEN
    CREATE POLICY problem_cases_read ON public.problem_cases FOR SELECT TO authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'zone_routine_logs' AND policyname = 'zone_routine_logs_read') THEN
    CREATE POLICY zone_routine_logs_read ON public.zone_routine_logs FOR SELECT TO authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'problem_case_actions' AND policyname = 'problem_case_actions_read') THEN
    CREATE POLICY problem_case_actions_read ON public.problem_case_actions FOR SELECT TO authenticated
      USING ((select public.is_manager()) OR (select public.is_owner()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'todo_assignments' AND policyname = 'todo_assignments_read') THEN
    CREATE POLICY todo_assignments_read ON public.todo_assignments FOR SELECT TO authenticated
      USING ((select public.is_manager()) OR (select public.is_owner()) OR worker_id = (select auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'problem_case_assignments' AND policyname = 'problem_case_assignments_read') THEN
    CREATE POLICY problem_case_assignments_read ON public.problem_case_assignments FOR SELECT TO authenticated
      USING ((select public.is_manager()) OR (select public.is_owner()) OR worker_id = (select auth.uid()));
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Views — derived on read
-- ---------------------------------------------------------------------------------

-- problem_case_logs — the live (effective) logs of every case, with their case/step.
CREATE OR REPLACE VIEW public.problem_case_logs WITH (security_invoker = true) AS
SELECT r.case_id, r.step_id, e.*
FROM public.task_logs r
JOIN public.effective_task_logs e ON e.log_id = r.log_id
WHERE r.case_id IS NOT NULL AND r.correction_of_log_id IS NULL;

-- case_severity_at — a case's severity as of p_at (1 mild … 4 critical), leaving out one
-- log (p_exclude: "before this log"). The latest of: the report that opened the case, each
-- check's "severity now", a manager's set_severity / open. A report another worker ADDED to
-- the live case (035) can only RAISE it: a lower number may just be a second opinion, while
-- a higher one is news. It counts until a later check or manager action sets the severity.
-- Used for the added report's alert; problem_case_state writes the same rule out as joins.
CREATE OR REPLACE FUNCTION public.case_severity_at(p_case UUID, p_at TIMESTAMPTZ, p_exclude UUID DEFAULT NULL)
RETURNS SMALLINT LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH c AS (SELECT report_log_id FROM public.problem_cases WHERE case_id = p_case),
  base AS (
    SELECT s.severity, s.at FROM (
      SELECT (l.form_data->>'severity')::smallint AS severity, l.submitted_at AS at
      FROM public.problem_case_logs l CROSS JOIN c
      WHERE l.case_id = p_case
        AND (l.task_type = 'problem_check' OR (l.task_type = 'problem_report' AND l.log_id = c.report_log_id))
        AND (l.form_data->>'severity') ~ '^[1-4]$'
        AND l.submitted_at <= p_at AND l.log_id IS DISTINCT FROM p_exclude
      UNION ALL
      SELECT a.severity, a.at FROM public.problem_case_actions a
      WHERE a.case_id = p_case AND a.action IN ('set_severity', 'open') AND a.severity IS NOT NULL AND a.at <= p_at
    ) s ORDER BY s.at DESC LIMIT 1
  ),
  added AS (
    SELECT MAX((l.form_data->>'severity')::smallint) AS severity
    FROM public.problem_case_logs l CROSS JOIN c
    WHERE l.case_id = p_case AND l.task_type = 'problem_report' AND l.log_id IS DISTINCT FROM c.report_log_id
      AND (l.form_data->>'severity') ~ '^[1-4]$'
      AND l.submitted_at <= p_at AND l.log_id IS DISTINCT FROM p_exclude
      AND l.submitted_at > COALESCE((SELECT at FROM base), '-infinity'::timestamptz)
  )
  SELECT GREATEST((SELECT severity FROM base), (SELECT severity FROM added))::smallint
$$;
REVOKE EXECUTE ON FUNCTION public.case_severity_at(UUID, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;

-- problem_case_state — a case plus what is derived from its logs and manager actions:
--   severity      case_severity_at's rule (above), now
--   last_outcome  the latest check's better/same/worse
--   treat_count / check_count, last_activity_at
CREATE OR REPLACE VIEW public.problem_case_state WITH (security_invoker = true) AS
SELECT
  c.*,
  t.zone,
  t.side,
  pt.problem_group,
  pt.name_th, pt.name_my, pt.name_en, pt.icon,
  GREATEST(sev.severity, added.severity)::smallint AS severity,
  chk.outcome AS last_outcome,
  chk.submitted_at AS last_check_at,
  COALESCE(n.treat_count, 0) AS treat_count,
  COALESCE(n.check_count, 0) AS check_count,
  n.last_log_at AS last_activity_at,
  rep.worker_id AS reported_by,
  rep.worker_name AS reported_by_name
FROM public.problem_cases c
JOIN public.trees t ON t.tree_id = c.tree_id
JOIN public.problem_types pt ON pt.problem_type_id = c.problem_type_id
LEFT JOIN public.problem_case_logs rep ON rep.log_id = c.report_log_id
-- Severity: case_severity_at's rule, written out as joins — a function call per case made
-- the dashboard ~60% slower. tests/sql/24 asserts the two agree.
LEFT JOIN LATERAL (
  SELECT s.severity, s.at FROM (
    SELECT (l.form_data->>'severity')::smallint AS severity, l.submitted_at AS at
    FROM public.problem_case_logs l
    WHERE l.case_id = c.case_id AND (l.task_type = 'problem_check' OR l.log_id = c.report_log_id)
      AND (l.form_data->>'severity') ~ '^[1-4]$'
    UNION ALL
    SELECT a.severity, a.at FROM public.problem_case_actions a
    WHERE a.case_id = c.case_id AND a.action IN ('set_severity', 'open') AND a.severity IS NOT NULL
  ) s ORDER BY s.at DESC LIMIT 1
) sev ON TRUE
LEFT JOIN LATERAL (
  SELECT MAX((l.form_data->>'severity')::smallint) AS severity
  FROM public.problem_case_logs l
  WHERE l.case_id = c.case_id AND l.task_type = 'problem_report' AND l.log_id IS DISTINCT FROM c.report_log_id
    AND (l.form_data->>'severity') ~ '^[1-4]$'
    AND l.submitted_at > COALESCE(sev.at, '-infinity'::timestamptz)
) added ON TRUE
LEFT JOIN LATERAL (
  SELECT l.form_data->>'outcome' AS outcome, l.submitted_at
  FROM public.problem_case_logs l
  WHERE l.case_id = c.case_id AND l.task_type = 'problem_check'
  ORDER BY l.submitted_at DESC LIMIT 1
) chk ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) FILTER (WHERE l.task_type = 'problem_treat')::int AS treat_count,
         COUNT(*) FILTER (WHERE l.task_type = 'problem_check')::int AS check_count,
         MAX(l.submitted_at) AS last_log_at
  FROM public.problem_case_logs l WHERE l.case_id = c.case_id
) n ON TRUE;

-- case_todos — one row per plan step of every OPEN case (a case waiting for the manager
-- to close it has no to-dos).
--   due_date  the last day to do it: Bangkok date of plan_started_at + day_offset + grace_days
--   due_today to do now: its day has come and it isn't overdue. With no days allowed that is
--             exactly the due date; a first treatment (3 days, T-107: a plan starts the moment a
--             report is sorted, so every one was "overdue" the next morning) is due from day 0.
--   done      a treat step: a log for that exact step since the plan (re)started.
--             a check step: ANY check logged on or after its due date (or for that step) —
--             a late check on day 8 covers the day-3 and day-7 checks, so a worker isn't
--             sent back for two checks in a row.
--
-- Plus one rolling SEVERITY follow-up per open case at severity 2+ (farm-confirmed, TH sheet
-- tab 1): level 2 → re-check within 3 days, level 3–4 → every day. step_id is NULL (it is
-- not a plan step; it is logged as an extra check), it is never "done" — its due date simply
-- moves on with each check — and it is due interval days after the last check (or the report).
CREATE OR REPLACE VIEW public.case_todos WITH (security_invoker = true) AS
SELECT
  'case:' || c.case_id || ':' || s.step_id AS todo_key,
  c.case_id,
  c.tree_id,
  t.zone,
  t.side,
  c.problem_type_id,
  s.step_id,
  s.kind,
  s.day_offset,
  s.action_th, s.action_my, s.action_en,
  s.suggested_products,
  s.confirmed,
  d.due_date,
  done.log_id AS done_log_id,
  done.log_id IS NOT NULL AS done,
  (done.log_id IS NULL AND d.due_date < (NOW() AT TIME ZONE 'Asia/Bangkok')::date) AS overdue,
  ((NOW() AT TIME ZONE 'Asia/Bangkok')::date BETWEEN d.due_date - s.grace_days AND d.due_date) AS due_today
FROM public.problem_cases c
JOIN public.trees t ON t.tree_id = c.tree_id
JOIN public.problem_steps s ON s.problem_type_id = c.problem_type_id AND s.active
CROSS JOIN LATERAL (
  SELECT (c.plan_started_at AT TIME ZONE 'Asia/Bangkok')::date + s.day_offset + s.grace_days AS due_date
) d
LEFT JOIN LATERAL (
  SELECT l.log_id FROM public.problem_case_logs l
  WHERE l.case_id = c.case_id AND l.submitted_at >= c.plan_started_at
    AND (l.step_id = s.step_id
         OR (s.kind = 'check' AND l.task_type = 'problem_check'
             AND (l.submitted_at AT TIME ZONE 'Asia/Bangkok')::date >= d.due_date))
  ORDER BY l.submitted_at LIMIT 1
) done ON TRUE
WHERE c.status = 'open'

UNION ALL

SELECT
  'case:' || st.case_id || ':severity' AS todo_key,
  st.case_id,
  st.tree_id,
  st.zone,
  st.side,
  st.problem_type_id,
  NULL::text AS step_id,
  'check'::text AS kind,
  NULL::integer AS day_offset,
  'ตรวจติดตามตามความรุนแรง (ระดับ ' || st.severity || ')' AS action_th,
  'ပြင်းထန်မှုအလိုက် စစ်ဆေးရန် (အဆင့် ' || st.severity || ')' AS action_my,
  'Follow-up check for severity ' || st.severity AS action_en,
  '{}'::text[] AS suggested_products,
  TRUE AS confirmed,
  f.due_date,
  NULL::uuid AS done_log_id,
  FALSE AS done,
  (f.due_date < (NOW() AT TIME ZONE 'Asia/Bangkok')::date) AS overdue,
  (f.due_date = (NOW() AT TIME ZONE 'Asia/Bangkok')::date) AS due_today
FROM public.problem_case_state st
CROSS JOIN LATERAL (
  SELECT (COALESCE(GREATEST(st.last_check_at, st.opened_at), st.opened_at) AT TIME ZONE 'Asia/Bangkok')::date
         + CASE WHEN st.severity >= 3 THEN 1 ELSE 3 END AS due_date
) f
WHERE st.status = 'open' AND st.severity >= 2;

-- zone_todos — today's watering, one row per zone side with active trees, plus the trees
-- to skip or water less (an open root-rot / base-rot case: waterlogging feeds Phytophthora).
CREATE OR REPLACE VIEW public.zone_todos WITH (security_invoker = true) AS
WITH today AS (SELECT (NOW() AT TIME ZONE 'Asia/Bangkok')::date AS day),
zones AS (
  SELECT zone, side, COUNT(*)::int AS trees FROM public.trees WHERE status = 'active' GROUP BY zone, side
)
SELECT
  'zone:' || z.zone || ':' || z.side || ':watering:' || today.day AS todo_key,
  z.zone, z.side, 'watering'::text AS routine, today.day, z.trees,
  r.routine_log_id IS NOT NULL AS done,
  r.worker_id AS done_by,
  CASE WHEN NULLIF(btrim(u.display_name_en), '') IS NULL OR btrim(u.display_name_en) = u.display_name
       THEN u.display_name ELSE u.display_name || ' (' || btrim(u.display_name_en) || ')' END AS done_by_name,
  r.duration_minutes,
  r.created_at AS done_at,
  COALESCE((
    SELECT array_agg(DISTINCT c.tree_id ORDER BY c.tree_id)
    FROM public.problem_cases c JOIN public.trees t ON t.tree_id = c.tree_id
    WHERE t.zone = z.zone AND t.side = z.side AND c.status IN ('open', 'ready_to_close')
      AND c.problem_type_id IN ('root_rot', 'base_rot')
  ), '{}') AS reduce_water_trees
FROM zones z
CROSS JOIN today
LEFT JOIN public.zone_routine_logs r
  ON r.zone = z.zone AND r.side = z.side AND r.routine = 'watering' AND r.day = today.day
LEFT JOIN public.users u ON u.id = r.worker_id;

-- ---------------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------------

-- Raise, re-tier or clear one log's alert of one subtype (the generic form of
-- sync_over_harvest_alert). Clearing marks it dismissed as 'corrected'.
CREATE OR REPLACE FUNCTION public.sync_log_alert(
  p_root UUID, p_subtype TEXT, p_on BOOLEAN, p_tier alert_tier, p_tree TEXT, p_worker UUID
) RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_alert UUID;
BEGIN
  SELECT alert_id INTO v_alert FROM public.alerts
  WHERE triggered_by_log_id = p_root AND subtype = p_subtype AND status IN ('open', 'reviewed')
  LIMIT 1;
  IF p_on THEN
    IF v_alert IS NULL THEN
      INSERT INTO public.alerts (tier, category, subtype, tree_id, worker_id, triggered_by_log_id)
      VALUES (p_tier, 'farm_health', p_subtype, p_tree, p_worker, p_root);
    ELSE
      UPDATE public.alerts SET tier = p_tier WHERE alert_id = v_alert;
    END IF;
  ELSIF v_alert IS NOT NULL THEN
    UPDATE public.alerts
    SET status = 'dismissed', resolution_action_taken = 'corrected', resolution_resolved_at = NOW()
    WHERE alert_id = v_alert;
  END IF;
END
$$;

-- The alerts a problem log raises, from its (current) values. Called on submit and on
-- correction, so changing a severity re-tiers the report's alert.
--   report: problem_reported — severity 3–4 urgent (tier 1), 1–2 needs review (tier 2).
--           A report ADDED to a live case (035) raises problem_worsening instead, and only
--           when it raises the case's severity (tier 1 at 3–4).
--   check:  problem_worsening (outcome worse), problem_ready_to_close (proposes closing)
CREATE OR REPLACE FUNCTION public.sync_problem_alerts(
  p_root UUID, p_type TEXT, p_form JSONB, p_tree TEXT, p_worker UUID
) RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_log   public.task_logs;
  v_first UUID;
  v_sev   INTEGER := CASE WHEN p_form->>'severity' ~ '^[1-4]$' THEN (p_form->>'severity')::int END;
  v_prev  INTEGER;
BEGIN
  IF p_type = 'problem_report' THEN
    SELECT * INTO v_log FROM public.task_logs WHERE log_id = p_root;
    SELECT report_log_id INTO v_first FROM public.problem_cases WHERE case_id = v_log.case_id;
    IF v_log.case_id IS NOT NULL AND v_first IS DISTINCT FROM p_root THEN
      v_prev := public.case_severity_at(v_log.case_id, v_log.submitted_at, p_root);
      PERFORM public.sync_log_alert(p_root, 'problem_worsening', v_sev IS NOT NULL AND (v_prev IS NULL OR v_sev > v_prev),
        CASE WHEN v_sev >= 3 THEN 'tier_1' ELSE 'tier_2' END::alert_tier, p_tree, p_worker);
      RETURN;
    END IF;
    PERFORM public.sync_log_alert(p_root, 'problem_reported', TRUE,
      CASE WHEN p_form->>'severity' IN ('3', '4') THEN 'tier_1' ELSE 'tier_2' END::alert_tier, p_tree, p_worker);
  ELSIF p_type = 'problem_check' THEN
    PERFORM public.sync_log_alert(p_root, 'problem_worsening', p_form->>'outcome' = 'worse', 'tier_2', p_tree, p_worker);
    PERFORM public.sync_log_alert(p_root, 'problem_ready_to_close',
      COALESCE(p_form->>'ready_to_close', 'false') = 'true', 'tier_2', p_tree, p_worker);
  END IF;
END
$$;

-- sync_case — the only writer of problem_cases.status (besides a manager's close/reopen).
-- Idempotent: recomputes from the logs, so it is safe after any submit/correction/void.
--   report voided              → voided
--   latest check proposes close → ready_to_close
--   otherwise                  → open
-- Only checks since the plan (re)started count: reopen, extend and a new diagnosis reset
-- plan_started_at, so an old "looks recovered" check can't flip the case straight back.
-- (Same rule as case_todos.)
CREATE OR REPLACE FUNCTION public.sync_case(p_case UUID)
RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  c public.problem_cases;
  v_status TEXT;
  v_ready BOOLEAN;
BEGIN
  SELECT * INTO c FROM public.problem_cases WHERE case_id = p_case;
  IF NOT FOUND OR c.status IN ('closed', 'voided') THEN
    RETURN;
  END IF;

  -- A case a manager opened has no report (report_log_id NULL); only a retracted report voids.
  IF c.report_log_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.effective_task_logs WHERE log_id = c.report_log_id) THEN
    v_status := 'voided';
  ELSE
    SELECT COALESCE(l.form_data->>'ready_to_close', 'false') = 'true' INTO v_ready
    FROM public.problem_case_logs l
    WHERE l.case_id = p_case AND l.task_type = 'problem_check'
      AND l.submitted_at >= c.plan_started_at
    ORDER BY l.submitted_at DESC LIMIT 1;
    v_status := CASE WHEN COALESCE(v_ready, FALSE) THEN 'ready_to_close' ELSE 'open' END;
  END IF;

  IF v_status IS DISTINCT FROM c.status THEN
    UPDATE public.problem_cases SET status = v_status WHERE case_id = p_case;
  END IF;
END
$$;

-- manager_case_action — what the crew lead (a manager account) does to a case:
--   set_severity (1–4), set_problem_type (diagnosis — e.g. from "not sure"; restarts the
--   plan for the new problem), extend (restart the plan from today), close (photo
--   required; resolves the case's open problem alerts), reopen (a closed case).
-- Lock order tree → case, like every case write. Returns {case_id} or {error}.
CREATE OR REPLACE FUNCTION public.manager_case_action(
  p_case UUID, p_actor UUID, p_action TEXT, p_severity INTEGER DEFAULT NULL,
  p_problem_type TEXT DEFAULT NULL, p_photo_url TEXT DEFAULT NULL, p_note TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  c public.problem_cases;
  v_tree TEXT;
BEGIN
  SELECT tree_id INTO v_tree FROM public.problem_cases WHERE case_id = p_case;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v_tree FOR UPDATE;
  SELECT * INTO c FROM public.problem_cases WHERE case_id = p_case FOR UPDATE;

  IF c.status = 'voided' THEN
    RETURN jsonb_build_object('error', 'case_not_open');
  END IF;
  IF p_action IN ('set_severity', 'set_problem_type', 'extend', 'close') AND c.status = 'closed' THEN
    RETURN jsonb_build_object('error', 'case_not_open');
  END IF;

  IF p_action = 'set_severity' THEN
    IF p_severity IS NULL OR p_severity NOT BETWEEN 1 AND 4 THEN
      RETURN jsonb_build_object('error', 'bad_request');
    END IF;

  ELSIF p_action = 'set_problem_type' THEN
    IF NOT EXISTS (SELECT 1 FROM public.problem_types WHERE problem_type_id = p_problem_type AND active) THEN
      RETURN jsonb_build_object('error', 'invalid_problem_type');
    END IF;
    IF p_problem_type = c.problem_type_id THEN
      RETURN jsonb_build_object('case_id', p_case);
    END IF;
    BEGIN
      UPDATE public.problem_cases SET problem_type_id = p_problem_type, plan_started_at = clock_timestamp()
      WHERE case_id = p_case;
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('error', 'problem_already_open', 'problem_type', p_problem_type);
    END;
    PERFORM public.sync_case(p_case);

  ELSIF p_action = 'extend' THEN
    UPDATE public.problem_cases SET plan_started_at = clock_timestamp() WHERE case_id = p_case;
    PERFORM public.sync_case(p_case);

  ELSIF p_action = 'close' THEN
    IF p_photo_url IS NULL OR p_photo_url = '' THEN
      RETURN jsonb_build_object('error', 'close_photo_required');
    END IF;
    UPDATE public.problem_cases
    SET status = 'closed', closed_at = clock_timestamp(), closed_by = p_actor,
        close_photo_url = p_photo_url, close_note = p_note
    WHERE case_id = p_case;
    UPDATE public.alerts a
    SET status = 'resolved', resolution_action_taken = 'problem_closed',
        resolution_resolved_by = p_actor, resolution_resolved_at = NOW(), resolution_notes = p_note
    FROM public.task_logs r
    WHERE r.log_id = a.triggered_by_log_id AND r.case_id = p_case
      AND a.subtype IN ('problem_reported', 'problem_worsening', 'problem_ready_to_close')
      AND a.status IN ('open', 'reviewed');

  ELSIF p_action = 'reopen' THEN
    IF c.status <> 'closed' THEN
      RETURN jsonb_build_object('error', 'bad_request');
    END IF;
    BEGIN
      UPDATE public.problem_cases
      SET status = 'open', closed_at = NULL, closed_by = NULL, close_photo_url = NULL, close_note = NULL,
          plan_started_at = clock_timestamp()
      WHERE case_id = p_case;
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('error', 'problem_already_open', 'problem_type', c.problem_type_id);
    END;
    PERFORM public.sync_case(p_case);

  ELSE
    RETURN jsonb_build_object('error', 'bad_request');
  END IF;

  INSERT INTO public.problem_case_actions (case_id, action, actor, severity, problem_type_id, photo_url, note)
  VALUES (p_case, p_action, p_actor,
          CASE WHEN p_action = 'set_severity' THEN p_severity END,
          CASE WHEN p_action = 'set_problem_type' THEN p_problem_type END,
          CASE WHEN p_action = 'close' THEN p_photo_url END,
          p_note);
  RETURN jsonb_build_object('case_id', p_case);
END
$$;

REVOKE EXECUTE ON FUNCTION public.sync_log_alert(UUID, TEXT, BOOLEAN, alert_tier, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_problem_alerts(UUID, TEXT, JSONB, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_case(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_case_action(UUID, UUID, TEXT, INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
