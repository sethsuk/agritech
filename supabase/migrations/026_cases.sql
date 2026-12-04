-- Cases: one problem on one tree, from report to closure, running a pinned version of the
-- problem's treatment plan. And the task_logs columns that tie a log to the case step it
-- completes and the product actually applied. Design: docs/features/tree-cases-and-care-plans.md.
-- Additive and re-runnable.
--
-- Written only by RPCs (T-023 submit_task_log opens a case from a problem report; T-024
-- manager RPCs resolve / continue / cancel), which lock the tree row first like every other
-- tree write. "No duplicate step work" (master rule S04) can't be a unique index — a voided
-- record must free its slot — so submit_task_log enforces it under that lock.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'case_status' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.case_status AS ENUM ('open', 'closure_proposed', 'resolved', 'cancelled');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.cases (
  case_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id          TEXT NOT NULL REFERENCES public.trees(tree_id),
  problem_code     TEXT NOT NULL REFERENCES public.problem_types(problem_code),
  plan_id          TEXT NOT NULL,
  plan_version     INTEGER NOT NULL,
  status           public.case_status NOT NULL DEFAULT 'open',
  opened_at        TIMESTAMPTZ NOT NULL,       -- the plan's anchor
  opened_by        UUID NOT NULL REFERENCES public.users(id),
  -- 1 starting · 2 moderate · 3 severe · 4 critical (farm sign-off workbook, tab 1).
  -- The *current* severity is derived: the latest case inspection's, else this.
  opened_severity  SMALLINT NOT NULL CHECK (opened_severity BETWEEN 1 AND 4),
  source_log_id    UUID REFERENCES public.task_logs(log_id),   -- the problem report, if any
  closed_at        TIMESTAMPTZ,
  closed_by        UUID REFERENCES public.users(id),
  close_note       TEXT,
  reopens_case_id  UUID REFERENCES public.cases(case_id),      -- a relapse points at the old case
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (plan_id, plan_version) REFERENCES public.plans (plan_id, version),
  CONSTRAINT cases_closed_consistent CHECK (
    (status IN ('open', 'closure_proposed') AND closed_at IS NULL AND closed_by IS NULL) OR
    (status IN ('resolved', 'cancelled')    AND closed_at IS NOT NULL AND closed_by IS NOT NULL)
  ),
  CONSTRAINT cases_not_own_relapse CHECK (reopens_case_id IS DISTINCT FROM case_id)
);

-- At most one live case per problem per tree.
CREATE UNIQUE INDEX IF NOT EXISTS uq_cases_one_live_per_problem ON public.cases (tree_id, problem_code)
  WHERE status IN ('open', 'closure_proposed');
CREATE INDEX IF NOT EXISTS idx_cases_tree ON public.cases (tree_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_cases_live ON public.cases (status) WHERE status IN ('open', 'closure_proposed');
CREATE INDEX IF NOT EXISTS idx_cases_problem ON public.cases (problem_code);
CREATE INDEX IF NOT EXISTS idx_cases_plan ON public.cases (plan_id, plan_version);
CREATE INDEX IF NOT EXISTS idx_cases_opened_by ON public.cases (opened_by);
CREATE INDEX IF NOT EXISTS idx_cases_closed_by ON public.cases (closed_by);
CREATE INDEX IF NOT EXISTS idx_cases_source_log ON public.cases (source_log_id);
CREATE INDEX IF NOT EXISTS idx_cases_reopens ON public.cases (reopens_case_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_cases_updated_at') THEN
    CREATE TRIGGER trg_cases_updated_at BEFORE UPDATE ON public.cases
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- A case's identity never changes, and its plan must be a treatment plan for its problem.
CREATE OR REPLACE FUNCTION public.cases_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_plan public.plans;
BEGIN
  IF TG_OP = 'UPDATE' AND (
       NEW.tree_id IS DISTINCT FROM OLD.tree_id OR NEW.problem_code IS DISTINCT FROM OLD.problem_code
    OR NEW.plan_id IS DISTINCT FROM OLD.plan_id OR NEW.plan_version IS DISTINCT FROM OLD.plan_version
    OR NEW.opened_at IS DISTINCT FROM OLD.opened_at OR NEW.source_log_id IS DISTINCT FROM OLD.source_log_id) THEN
    RAISE EXCEPTION 'case %: tree, problem, plan, open date and source log are fixed', OLD.case_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO v_plan FROM public.plans WHERE plan_id = NEW.plan_id AND version = NEW.plan_version;
    IF v_plan.anchor <> 'case_opened' OR v_plan.problem_code IS DISTINCT FROM NEW.problem_code THEN
      RAISE EXCEPTION 'case plan %/v% is not the treatment plan for %', NEW.plan_id, NEW.plan_version, NEW.problem_code
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_cases_guard') THEN
    CREATE TRIGGER trg_cases_guard BEFORE INSERT OR UPDATE ON public.cases
      FOR EACH ROW EXECUTE FUNCTION public.cases_guard();
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public.cases_guard() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------
-- task_logs: which case step a log completes, and what product it applied.
--   case_id / step_id / occurrence are the record's identity (like set_id): set on the root
--   log only, never changed by a correction.
--   product_id / product_amount / product_unit are values: a correction row carries the
--   corrected values (T-023), and effective_case_logs reads the latest.
-- ---------------------------------------------------------------------------------
ALTER TABLE public.task_logs
  ADD COLUMN IF NOT EXISTS case_id        UUID REFERENCES public.cases(case_id),
  ADD COLUMN IF NOT EXISTS step_id        UUID REFERENCES public.plan_steps(step_id),
  ADD COLUMN IF NOT EXISTS occurrence     SMALLINT,
  ADD COLUMN IF NOT EXISTS product_id     TEXT REFERENCES public.products(product_id),
  ADD COLUMN IF NOT EXISTS product_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS product_unit   TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_logs_case_step_shape') THEN
    ALTER TABLE public.task_logs ADD CONSTRAINT task_logs_case_step_shape CHECK (
      -- a step belongs to a case, and has an occurrence; an occurrence needs a step
      (step_id IS NULL OR case_id IS NOT NULL)
      AND ((step_id IS NULL) = (occurrence IS NULL))
      AND (occurrence IS NULL OR occurrence >= 0)
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_logs_product_shape') THEN
    ALTER TABLE public.task_logs ADD CONSTRAINT task_logs_product_shape CHECK (
      -- an amount comes with a product and a unit
      (product_amount IS NULL OR (product_id IS NOT NULL AND product_unit IS NOT NULL AND product_amount > 0))
      AND (product_unit IS NULL OR product_amount IS NOT NULL)
    );
  END IF;
END $$;

-- Finding a step's logs (to-dos, duplicate check) and a case's logs.
CREATE INDEX IF NOT EXISTS idx_task_logs_case_step ON public.task_logs (case_id, step_id, occurrence)
  WHERE case_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_logs_step ON public.task_logs (step_id) WHERE step_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_logs_product ON public.task_logs (product_id) WHERE product_id IS NOT NULL;

-- ---------------------------------------------------------------------------------
-- effective_case_logs — one row per *live* record that belongs to a case: the record's
-- case/step/occurrence and its current product (latest correction applied). Built on
-- effective_task_logs, so voided records are gone and corrections count once. (A separate
-- view because effective_task_logs is defined in 013, which runs before these columns exist.)
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.effective_case_logs WITH (security_invoker = true) AS
SELECT
  e.log_id,
  e.tree_id,
  e.task_type,
  e.worker_id,
  e.submitted_at,
  e.validation_status,
  e.form_data,
  r.case_id,
  r.step_id,
  r.occurrence,
  CASE WHEN c.log_id IS NULL THEN r.product_id     ELSE c.product_id     END AS product_id,
  CASE WHEN c.log_id IS NULL THEN r.product_amount ELSE c.product_amount END AS product_amount,
  CASE WHEN c.log_id IS NULL THEN r.product_unit   ELSE c.product_unit   END AS product_unit,
  e.latest_correction_id
FROM public.effective_task_logs e
JOIN public.task_logs r ON r.log_id = e.log_id
LEFT JOIN public.task_logs c ON c.log_id = e.latest_correction_id
WHERE r.case_id IS NOT NULL;

-- ---------------------------------------------------------------------------------
-- RLS — defense in depth: signed-in users read cases (workers see them on the tree page);
-- staff write. Real writes go through the server's RPCs.
-- ---------------------------------------------------------------------------------
ALTER TABLE public.cases ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'cases' AND policyname = 'cases_read') THEN
    CREATE POLICY cases_read ON public.cases FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'cases' AND policyname = 'cases_write_staff') THEN
    CREATE POLICY cases_write_staff ON public.cases FOR ALL TO authenticated
      USING ((select public.is_manager()) OR (select public.is_owner()))
      WITH CHECK ((select public.is_manager()) OR (select public.is_owner()));
  END IF;
END $$;
