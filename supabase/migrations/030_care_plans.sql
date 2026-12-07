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
--          its end day, done by a log of that step. A repeating step (repeat_days, PH-08) comes
--          back repeat_days after each 'spray_again' log until one says 'clear'.
--          staff_only steps (the sheet gives them to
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
-- A repeating step (PH-08): after a log whose outcome is 'spray_again' it is due again this
-- many days later, until a log says 'clear'. See care_step_state.
ALTER TABLE public.care_plan_steps ADD COLUMN IF NOT EXISTS repeat_days INTEGER CHECK (repeat_days > 0);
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

-- A supervisor's confirmation of a worker's "gone" on a repeating step (PH-08; farm/owner,
-- Dec 2026: the supervisor confirms, like closing a problem). confirm_clear finishes the
-- step; reject_clear ("spray again") makes it due again today. log_id = the "gone" log.
CREATE TABLE IF NOT EXISTS public.care_plan_actions (
  action_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.care_plans(plan_id),
  step_id TEXT NOT NULL REFERENCES public.care_plan_steps(step_id),
  action TEXT NOT NULL CHECK (action IN ('confirm_clear', 'reject_clear')),
  log_id UUID NOT NULL REFERENCES public.task_logs(log_id),
  actor UUID NOT NULL REFERENCES public.users(id),
  at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_care_plan_actions_log ON public.care_plan_actions(log_id, at);
ALTER TABLE public.care_plan_actions ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'care_plan_actions_read') THEN
    CREATE POLICY care_plan_actions_read ON public.care_plan_actions FOR SELECT TO authenticated USING (TRUE);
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

-- care_step_state — every step of every plan, with its window and state.
--   A plain step: window = Day 0 + [start_day, end_day]; done by one log of it.
--   The day-120 check: done only by a log whose decision is 'approved' ("not yet" = redo).
--   A REPEATING step (repeat_days set — PH-08, insect check, farm's answer Dec 2026): each log
--   records an outcome. 'spray_again' (still found, sprayed) makes it due again repeat_days
--   after that log — the reminder of which trees need re-spraying. 'clear' (gone) by a
--   worker waits for a supervisor (awaiting_confirmation): confirm_clear finishes it,
--   reject_clear makes it due again that day. A supervisor's own 'clear' finishes it.
--   repeat_round = how many logs it has had (0 = never done).
CREATE OR REPLACE VIEW public.care_step_state WITH (security_invoker = true) AS
SELECT
  p.plan_id, p.tree_id, p.plan_type_id, p.status AS plan_status,
  s.step_id, s.task_def_id, s.start_day, s.end_day, s.repeat_days,
  s.title_th, s.title_my, s.title_en, s.detail_th, s.detail_my, s.detail_en,
  s.note_th, s.note_my, s.note_en, s.staff_only, s.sort_order,
  w.start_date, w.end_date,
  done.log_id AS done_log_id,
  done.log_id IS NOT NULL AS done,
  (w.start_date <= (NOW() AT TIME ZONE 'Asia/Bangkok')::date) AS visible,
  (done.log_id IS NULL AND NOT rs.awaiting AND w.end_date < (NOW() AT TIME ZONE 'Asia/Bangkok')::date) AS overdue,
  COALESCE(n.rounds, 0) AS repeat_round,
  last.submitted_at AS last_log_at,
  rs.awaiting AS awaiting_confirmation,
  last.log_id AS last_log_id
FROM public.care_plans p
JOIN public.care_plan_steps s ON s.plan_type_id = p.plan_type_id AND s.active
LEFT JOIN LATERAL (
  SELECT l.log_id, l.submitted_at, l.form_data->>'outcome' AS outcome,
         EXISTS (SELECT 1 FROM public.users u WHERE u.id = l.worker_id AND u.role IN ('manager', 'owner')) AS by_staff
  FROM public.care_plan_logs l
  WHERE l.plan_id = p.plan_id AND l.plan_step_id = s.step_id
  ORDER BY l.submitted_at DESC LIMIT 1
) last ON TRUE
LEFT JOIN LATERAL (
  SELECT a.action, a.at FROM public.care_plan_actions a
  WHERE a.log_id = last.log_id ORDER BY a.at DESC LIMIT 1
) rev ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*)::int AS rounds FROM public.care_plan_logs l
  WHERE l.plan_id = p.plan_id AND l.plan_step_id = s.step_id
) n ON TRUE
CROSS JOIN LATERAL (
  SELECT
    (s.repeat_days IS NOT NULL AND last.outcome = 'clear'
      AND (last.by_staff OR rev.action = 'confirm_clear')) AS clear_ok,
    (s.repeat_days IS NOT NULL AND last.outcome = 'clear'
      AND NOT last.by_staff AND rev.action IS NULL) AS awaiting,
    CASE
      WHEN s.repeat_days IS NOT NULL AND last.outcome = 'spray_again'
        THEN (last.submitted_at AT TIME ZONE 'Asia/Bangkok')::date + s.repeat_days
      WHEN s.repeat_days IS NOT NULL AND last.outcome = 'clear' AND rev.action = 'reject_clear'
        THEN (rev.at AT TIME ZONE 'Asia/Bangkok')::date
      WHEN s.repeat_days IS NOT NULL AND last.outcome = 'clear'
        THEN (last.submitted_at AT TIME ZONE 'Asia/Bangkok')::date
    END AS due
) rs
CROSS JOIN LATERAL (
  SELECT COALESCE(rs.due, p.day0 + s.start_day) AS start_date,
         COALESCE(rs.due, p.day0 + s.end_day) AS end_date
) w
LEFT JOIN LATERAL (
  SELECT l.log_id FROM public.care_plan_logs l
  WHERE l.plan_id = p.plan_id AND l.plan_step_id = s.step_id
    AND CASE
          WHEN l.task_type = 'care_approval' THEN l.form_data->>'decision' = 'approved'
          WHEN s.repeat_days IS NOT NULL THEN rs.clear_ok AND l.log_id = last.log_id
          ELSE TRUE
        END
  ORDER BY l.submitted_at LIMIT 1
) done ON TRUE;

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
  COALESCE(n.overdue_count, 0) AS overdue_count,
  COALESCE(n.awaiting_count, 0) AS awaiting_count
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
         COUNT(*) FILTER (WHERE ss.done)::int AS steps_done,
         COUNT(*) FILTER (WHERE ss.overdue)::int AS overdue_count,
         COUNT(*) FILTER (WHERE ss.awaiting_confirmation)::int AS awaiting_count
  FROM public.care_step_state ss WHERE ss.plan_id = p.plan_id
) n ON TRUE;

-- care_todos — one row per step of every OPEN plan (care_step_state + the tree's zone).
--   start_date / end_date  the step's window (for a repeating step after 'spray_again': the
--                          re-check day); visible once it has started; overdue after it ends.
CREATE OR REPLACE VIEW public.care_todos WITH (security_invoker = true) AS
SELECT
  'plan:' || ss.plan_id || ':' || ss.step_id AS todo_key,
  ss.plan_id,
  ss.tree_id,
  t.zone,
  t.side,
  ss.plan_type_id,
  ss.step_id,
  ss.task_def_id,
  ss.start_day, ss.end_day,
  ss.title_th, ss.title_my, ss.title_en,
  ss.detail_th, ss.detail_my, ss.detail_en,
  ss.note_th, ss.note_my, ss.note_en,
  ss.staff_only,
  ss.sort_order,
  ss.start_date,
  ss.end_date,
  ss.done_log_id,
  ss.done,
  ss.visible,
  ss.overdue,
  ss.repeat_days,
  ss.repeat_round,
  ss.last_log_at,
  ss.awaiting_confirmation,
  ss.last_log_id
FROM public.care_step_state ss
JOIN public.trees t ON t.tree_id = ss.tree_id
WHERE ss.plan_status = 'open';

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
  -- A done step isn't logged twice. The day-120 check repeats until approved, and a
  -- repeating step (PH-08) until a log says 'clear' — care_step_state decides "done".
  IF EXISTS (SELECT 1 FROM public.care_step_state WHERE plan_id = p_plan AND step_id = p_step AND done) THEN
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

-- A supervisor confirms (confirm_clear) or rejects (reject_clear → spray again, due today) a
-- worker's "gone" on a repeating step. Only while it is awaiting confirmation. Tree lock first.
CREATE OR REPLACE FUNCTION public.manager_care_step_action(
  p_plan UUID, p_step TEXT, p_actor UUID, p_action TEXT, p_note TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_tree TEXT;
  v_log UUID;
BEGIN
  IF p_action NOT IN ('confirm_clear', 'reject_clear') THEN
    RETURN jsonb_build_object('error', 'bad_request');
  END IF;
  SELECT tree_id INTO v_tree FROM public.care_plans WHERE plan_id = p_plan AND status = 'open';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'plan_not_open');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v_tree FOR UPDATE;
  SELECT last_log_id INTO v_log FROM public.care_step_state
  WHERE plan_id = p_plan AND step_id = p_step AND awaiting_confirmation;
  IF v_log IS NULL THEN
    RETURN jsonb_build_object('error', 'step_not_awaiting');
  END IF;
  INSERT INTO public.care_plan_actions (plan_id, step_id, action, log_id, actor, note)
  VALUES (p_plan, p_step, p_action, v_log, p_actor, p_note);
  RETURN jsonb_build_object('plan_id', p_plan, 'step_id', p_step);
END
$$;

REVOKE EXECUTE ON FUNCTION public.manager_care_step_action(UUID, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.start_care_plan(TEXT, TEXT, DATE, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.maybe_start_post_harvest(TEXT, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_care_log(TEXT, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_plan(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_start_care_plan(UUID, TEXT, DATE, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_cancel_care_plan(UUID, UUID) FROM PUBLIC, anon, authenticated;
