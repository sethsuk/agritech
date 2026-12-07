-- Care plans — a fixed schedule of work for one tree, counted from a Day 0 (Dec 2026).
-- The first one is the farm's post-harvest recovery plan (แผนฟื้นฟูทุเรียนหลังเก็บเกี่ยว 120
-- วัน, trees_data/แผนฟื้นฟู…xlsx): 15 steps PH-01…PH-15 from the tree's last harvest to the
-- day-120 check that approves it for flowering. Other stage plans (new trees, flowering)
-- can be added later as rows: a plan type + its steps (seed data, supabase/seed/05_*).
--
-- Like problem cases: identity and lifecycle in care_plans, to-dos DERIVED (care_todos).
--   Start  automatically when a harvest leaves the tree with no open set (its last pick),
--          Day 0 = that harvest's Bangkok date; or a supervisor starts it (manager_start_care_plan)
--          for a tree or a whole zone, choosing Day 0. A new start supersedes an open plan.
--   Steps  a window [start_day, end_day] after Day 0: shown from its start day, overdue after
--          its end day, done by a log of that step. staff_only steps (the sheet gives them to
--          the crew lead / farm manager — both the manager role here) refuse a worker's log.
--   Forms  each step names the task definition it opens: care_task_v1 (generic: products,
--          amount, photos, note), care_group_v1 (day-1 health group A–D) or
--          care_approval_v1 (day-120 checklist + decision).
--   Close  an approval log whose decision is 'approved' closes the plan (outcome approved);
--          voiding it reopens. sync_plan() is the only writer of status, besides a
--          supervisor's cancel and a new plan superseding an old one.
-- Re-runnable.

CREATE TABLE IF NOT EXISTS public.care_plan_types (
  plan_type_id TEXT PRIMARY KEY,                 -- 'post_harvest'
  name_th TEXT NOT NULL, name_my TEXT NOT NULL, name_en TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '📋',
  length_days INTEGER NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.care_plan_steps (
  step_id TEXT PRIMARY KEY,                      -- the farm's Task ID, e.g. 'PH-07'
  plan_type_id TEXT NOT NULL REFERENCES public.care_plan_types(plan_type_id),
  start_day INTEGER NOT NULL CHECK (start_day >= 0),
  end_day INTEGER NOT NULL,
  CHECK (end_day >= start_day),
  task_def_id TEXT NOT NULL REFERENCES public.task_definitions(task_def_id),
  title_th TEXT NOT NULL, title_my TEXT NOT NULL, title_en TEXT NOT NULL,
  detail_th TEXT NOT NULL, detail_my TEXT NOT NULL, detail_en TEXT NOT NULL,
  note_th TEXT, note_my TEXT, note_en TEXT,
  staff_only BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_care_plan_steps_type ON public.care_plan_steps(plan_type_id, start_day);

CREATE TABLE IF NOT EXISTS public.care_plans (
  plan_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id TEXT NOT NULL REFERENCES public.trees(tree_id),
  plan_type_id TEXT NOT NULL REFERENCES public.care_plan_types(plan_type_id),
  day0 DATE NOT NULL,                            -- Bangkok date; step days count from here
  started_from TEXT NOT NULL CHECK (started_from IN ('harvest', 'manager')),
  start_log_id UUID REFERENCES public.task_logs(log_id), -- the last-pick harvest, when automatic
  started_by UUID REFERENCES public.users(id),           -- the supervisor, when manual
  -- open → closed. outcome: approved (day-120 decision), cancelled (supervisor),
  -- superseded (a newer plan of the same type started on the tree).
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  outcome TEXT CHECK (outcome IN ('approved', 'cancelled', 'superseded')),
  closed_at TIMESTAMPTZ,
  closed_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One open plan per type per tree, so a step log always maps to exactly one plan.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_care_plans_open ON public.care_plans(tree_id, plan_type_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_care_plans_tree ON public.care_plans(tree_id);

ALTER TABLE public.task_logs ADD COLUMN IF NOT EXISTS plan_id UUID REFERENCES public.care_plans(plan_id);
ALTER TABLE public.task_logs ADD COLUMN IF NOT EXISTS plan_step_id TEXT REFERENCES public.care_plan_steps(step_id);
CREATE INDEX IF NOT EXISTS idx_task_logs_plan ON public.task_logs(plan_id, submitted_at) WHERE plan_id IS NOT NULL;

ALTER TABLE public.care_plan_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.care_plan_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.care_plans ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'care_plan_types_read') THEN
    CREATE POLICY care_plan_types_read ON public.care_plan_types FOR SELECT TO authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'care_plan_steps_read') THEN
    CREATE POLICY care_plan_steps_read ON public.care_plan_steps FOR SELECT TO authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'care_plans_read') THEN
    CREATE POLICY care_plans_read ON public.care_plans FOR SELECT TO authenticated USING (TRUE);
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------------

-- care_plan_logs — the live (effective) logs of every plan, with their plan/step.
CREATE OR REPLACE VIEW public.care_plan_logs WITH (security_invoker = true) AS
SELECT r.plan_id, r.plan_step_id, e.*
FROM public.task_logs r
JOIN public.effective_task_logs e ON e.log_id = r.log_id
WHERE r.plan_id IS NOT NULL AND r.correction_of_log_id IS NULL;

-- care_plan_state — a plan plus what is derived from its logs:
--   day_n         days since Day 0 (Bangkok), health_group the latest day-1 group (A–D),
--   steps_done / steps_total, overdue_count, last decision of the day-120 check.
CREATE OR REPLACE VIEW public.care_plan_state WITH (security_invoker = true) AS
SELECT
  p.*,
  t.zone, t.side,
  pt.name_th, pt.name_my, pt.name_en, pt.icon, pt.length_days,
  ((NOW() AT TIME ZONE 'Asia/Bangkok')::date - p.day0) AS day_n,
  grp.health_group,
  dec.decision AS last_decision,
  dec.submitted_at AS last_decision_at,
  COALESCE(n.steps_total, 0) AS steps_total,
  COALESCE(n.steps_done, 0) AS steps_done,
  COALESCE(n.overdue_count, 0) AS overdue_count
FROM public.care_plans p
JOIN public.trees t ON t.tree_id = p.tree_id
JOIN public.care_plan_types pt ON pt.plan_type_id = p.plan_type_id
LEFT JOIN LATERAL (
  SELECT l.form_data->>'health_group' AS health_group FROM public.care_plan_logs l
  WHERE l.plan_id = p.plan_id AND l.task_type = 'care_group'
  ORDER BY l.submitted_at DESC LIMIT 1
) grp ON TRUE
LEFT JOIN LATERAL (
  SELECT l.form_data->>'decision' AS decision, l.submitted_at FROM public.care_plan_logs l
  WHERE l.plan_id = p.plan_id AND l.task_type = 'care_approval'
  ORDER BY l.submitted_at DESC LIMIT 1
) dec ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*)::int AS steps_total,
         COUNT(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM public.care_plan_logs l WHERE l.plan_id = p.plan_id AND l.plan_step_id = s.step_id
             AND (l.task_type <> 'care_approval' OR l.form_data->>'decision' = 'approved')))::int AS steps_done,
         COUNT(*) FILTER (WHERE p.day0 + s.end_day < (NOW() AT TIME ZONE 'Asia/Bangkok')::date AND NOT EXISTS (
           SELECT 1 FROM public.care_plan_logs l WHERE l.plan_id = p.plan_id AND l.plan_step_id = s.step_id
             AND (l.task_type <> 'care_approval' OR l.form_data->>'decision' = 'approved')))::int AS overdue_count
  FROM public.care_plan_steps s WHERE s.plan_type_id = p.plan_type_id AND s.active
) n ON TRUE;

-- care_todos — one row per step of every OPEN plan.
--   start_date / end_date  Day 0 + the step's window
--   done                   a log of that step on this plan (for the day-120 check: one whose
--                          decision is 'approved' — "not yet" leaves it to do again)
--   visible                the window has started (start_date ≤ today)
--   overdue                not done and the window has ended
CREATE OR REPLACE VIEW public.care_todos WITH (security_invoker = true) AS
SELECT
  'plan:' || p.plan_id || ':' || s.step_id AS todo_key,
  p.plan_id,
  p.tree_id,
  t.zone,
  t.side,
  p.plan_type_id,
  s.step_id,
  s.task_def_id,
  s.start_day, s.end_day,
  s.title_th, s.title_my, s.title_en,
  s.detail_th, s.detail_my, s.detail_en,
  s.note_th, s.note_my, s.note_en,
  s.staff_only,
  s.sort_order,
  p.day0 + s.start_day AS start_date,
  p.day0 + s.end_day AS end_date,
  done.log_id AS done_log_id,
  done.log_id IS NOT NULL AS done,
  (p.day0 + s.start_day <= (NOW() AT TIME ZONE 'Asia/Bangkok')::date) AS visible,
  (done.log_id IS NULL AND p.day0 + s.end_day < (NOW() AT TIME ZONE 'Asia/Bangkok')::date) AS overdue
FROM public.care_plans p
JOIN public.trees t ON t.tree_id = p.tree_id
JOIN public.care_plan_steps s ON s.plan_type_id = p.plan_type_id AND s.active
LEFT JOIN LATERAL (
  SELECT l.log_id FROM public.care_plan_logs l
  WHERE l.plan_id = p.plan_id AND l.plan_step_id = s.step_id
    AND (l.task_type <> 'care_approval' OR l.form_data->>'decision' = 'approved')
  ORDER BY l.submitted_at LIMIT 1
) done ON TRUE
WHERE p.status = 'open';

-- ---------------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------------

-- Start a plan on a tree (caller holds the tree lock). An open plan of the same type is
-- closed as superseded first — a new season's harvest replaces last season's plan.
CREATE OR REPLACE FUNCTION public.start_care_plan(
  p_tree TEXT, p_type TEXT, p_day0 DATE, p_from TEXT, p_log UUID, p_actor UUID
) RETURNS UUID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_plan UUID;
BEGIN
  UPDATE public.care_plans SET status = 'closed', outcome = 'superseded', closed_at = clock_timestamp(), closed_by = p_actor
  WHERE tree_id = p_tree AND plan_type_id = p_type AND status = 'open';
  INSERT INTO public.care_plans (tree_id, plan_type_id, day0, started_from, start_log_id, started_by)
  VALUES (p_tree, p_type, p_day0, p_from, p_log, CASE WHEN p_from = 'manager' THEN p_actor END)
  RETURNING plan_id INTO v_plan;
  RETURN v_plan;
END
$$;

-- After a harvest: if it left the tree with no open set (the season's last pick), start the
-- post-harvest plan with Day 0 = the harvest's Bangkok date. Called by submit_task_log.
-- A plan this same harvest already started is left alone (idempotent).
CREATE OR REPLACE FUNCTION public.maybe_start_post_harvest(p_tree TEXT, p_log UUID, p_at TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.care_plan_types WHERE plan_type_id = 'post_harvest' AND active) THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.sets WHERE tree_id = p_tree AND closed_at IS NULL) THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.care_plans WHERE start_log_id = p_log) THEN
    RETURN;
  END IF;
  PERFORM public.start_care_plan(p_tree, 'post_harvest', (p_at AT TIME ZONE 'Asia/Bangkok')::date, 'harvest', p_log, NULL);
END
$$;

-- Checks for a care-plan log at submit (submit_task_log). Returns an error object or NULL.
CREATE OR REPLACE FUNCTION public.check_care_log(
  p_tree TEXT, p_worker UUID, p_plan UUID, p_step TEXT, p_task_def TEXT
) RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_plan public.care_plans;
  v_step public.care_plan_steps;
BEGIN
  SELECT * INTO v_plan FROM public.care_plans WHERE plan_id = p_plan AND tree_id = p_tree;
  IF NOT FOUND OR v_plan.status <> 'open' THEN
    RETURN jsonb_build_object('error', 'plan_not_open');
  END IF;
  SELECT * INTO v_step FROM public.care_plan_steps
  WHERE step_id = p_step AND plan_type_id = v_plan.plan_type_id AND active;
  IF NOT FOUND OR v_step.task_def_id <> p_task_def THEN
    RETURN jsonb_build_object('error', 'invalid_step');
  END IF;
  IF v_step.staff_only AND NOT EXISTS (
    SELECT 1 FROM public.users WHERE id = p_worker AND role IN ('manager', 'owner')
  ) THEN
    RETURN jsonb_build_object('error', 'step_staff_only');
  END IF;
  -- A done step isn't logged twice (the day-120 check may be repeated until approved).
  IF v_step.task_def_id <> 'care_approval_v1' AND EXISTS (
    SELECT 1 FROM public.care_plan_logs WHERE plan_id = p_plan AND plan_step_id = p_step
  ) THEN
    RETURN jsonb_build_object('error', 'step_already_done');
  END IF;
  RETURN NULL;
END
$$;

-- sync_plan — the only writer of care_plans.status/outcome from logs. Idempotent.
--   an effective day-120 log with decision 'approved' → closed / approved
--   otherwise (e.g. that log was voided or corrected to 'not yet') → open again
-- Cancelled and superseded plans are left alone.
CREATE OR REPLACE FUNCTION public.sync_plan(p_plan UUID)
RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  p public.care_plans;
  v_approved_at TIMESTAMPTZ;
  v_by UUID;
BEGIN
  SELECT * INTO p FROM public.care_plans WHERE plan_id = p_plan;
  IF NOT FOUND OR p.outcome IN ('cancelled', 'superseded') THEN
    RETURN;
  END IF;
  SELECT l.submitted_at, l.worker_id INTO v_approved_at, v_by FROM public.care_plan_logs l
  WHERE l.plan_id = p_plan AND l.task_type = 'care_approval' AND l.form_data->>'decision' = 'approved'
  ORDER BY l.submitted_at LIMIT 1;
  IF v_approved_at IS NOT NULL AND p.status = 'open' THEN
    -- Reopening for a newer open plan would break the one-open-plan rule; only close here.
    UPDATE public.care_plans SET status = 'closed', outcome = 'approved', closed_at = v_approved_at, closed_by = v_by
    WHERE plan_id = p_plan;
  ELSIF v_approved_at IS NULL AND p.status = 'closed' AND NOT EXISTS (
    SELECT 1 FROM public.care_plans WHERE tree_id = p.tree_id AND plan_type_id = p.plan_type_id AND status = 'open'
  ) THEN
    UPDATE public.care_plans SET status = 'open', outcome = NULL, closed_at = NULL, closed_by = NULL
    WHERE plan_id = p_plan;
  END IF;
END
$$;

-- A supervisor starts a plan on one tree, or on every active tree of a zone side (p_tree
-- NULL, p_zone + p_side). Day 0 = p_day0. Trees that already have an open plan of this type
-- are skipped unless p_replace. Locks each tree (tree first, like every write).
-- Returns {started: n, skipped: n} or {error}.
CREATE OR REPLACE FUNCTION public.manager_start_care_plan(
  p_actor UUID, p_type TEXT, p_day0 DATE, p_tree TEXT DEFAULT NULL, p_zone TEXT DEFAULT NULL,
  p_side TEXT DEFAULT NULL, p_replace BOOLEAN DEFAULT FALSE
) RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_tree TEXT;
  v_started INTEGER := 0;
  v_skipped INTEGER := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.care_plan_types WHERE plan_type_id = p_type AND active) THEN
    RETURN jsonb_build_object('error', 'invalid_plan_type');
  END IF;
  IF p_day0 IS NULL OR p_day0 > (NOW() AT TIME ZONE 'Asia/Bangkok')::date THEN
    RETURN jsonb_build_object('error', 'invalid_day0');
  END IF;
  IF p_tree IS NULL AND p_zone IS NULL THEN
    RETURN jsonb_build_object('error', 'bad_request');
  END IF;
  FOR v_tree IN
    SELECT tree_id FROM public.trees
    WHERE status = 'active'
      AND (p_tree IS NULL OR tree_id = p_tree)
      AND (p_zone IS NULL OR (zone = p_zone AND side = COALESCE(p_side, side)))
    ORDER BY tree_id
    FOR UPDATE
  LOOP
    IF NOT p_replace AND EXISTS (
      SELECT 1 FROM public.care_plans WHERE tree_id = v_tree AND plan_type_id = p_type AND status = 'open'
    ) THEN
      v_skipped := v_skipped + 1;
    ELSE
      PERFORM public.start_care_plan(v_tree, p_type, p_day0, 'manager', NULL, p_actor);
      v_started := v_started + 1;
    END IF;
  END LOOP;
  IF v_started + v_skipped = 0 THEN
    RETURN jsonb_build_object('error', 'tree_not_found');
  END IF;
  RETURN jsonb_build_object('started', v_started, 'skipped', v_skipped);
END
$$;

-- A supervisor cancels an open plan (e.g. the tree was harvested again, retired, or the
-- plan was started by mistake). Its logs stay.
CREATE OR REPLACE FUNCTION public.manager_cancel_care_plan(p_plan UUID, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_tree TEXT;
BEGIN
  SELECT tree_id INTO v_tree FROM public.care_plans WHERE plan_id = p_plan;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v_tree FOR UPDATE;
  UPDATE public.care_plans SET status = 'closed', outcome = 'cancelled', closed_at = clock_timestamp(), closed_by = p_actor
  WHERE plan_id = p_plan AND status = 'open';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'plan_not_open');
  END IF;
  RETURN jsonb_build_object('plan_id', p_plan);
END
$$;

REVOKE EXECUTE ON FUNCTION public.start_care_plan(TEXT, TEXT, DATE, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.maybe_start_post_harvest(TEXT, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_care_log(TEXT, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_plan(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_start_care_plan(UUID, TEXT, DATE, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_cancel_care_plan(UUID, UUID) FROM PUBLIC, anon, authenticated;
