-- Problem types and versioned care plans. A plan is a numbered sequence of steps counted in
-- days from an anchor date (a case opening, later a planting or bloom date); a treatment plan
-- belongs to one problem type. Design: docs/features/tree-cases-and-care-plans.md.
-- Additive and re-runnable.
--
-- Versioning (master-data acceptance test AT09): a plan is edited only as a *draft* version;
-- activating it retires the previous active version. Active and retired versions are frozen
-- — their steps and step products can't change — because cases pin the version they opened
-- with (026), and their to-dos must not move under them.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'plan_anchor' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.plan_anchor AS ENUM ('case_opened', 'planted', 'bloom', 'harvest_end');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'plan_status' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.plan_status AS ENUM ('draft', 'active', 'retired');
  END IF;
  -- What the worker does at a step; the app maps each kind to its form (case inspection,
  -- treatment application, or a plain checklist). Only 'apply' steps carry products.
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'plan_step_kind' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.plan_step_kind AS ENUM ('inspect', 'apply', 'other');
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Problem types — the farm's catalogue (T01 root rot … T08 soil & water). Data, not code.
-- Thai is required; Burmese and English fall back to Thai until translated.
-- ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.problem_types (
  problem_code          TEXT PRIMARY KEY CHECK (problem_code ~ '^[A-Z][0-9]{2}$'),  -- 'T01'
  name_th               TEXT NOT NULL CHECK (btrim(name_th) <> ''),
  name_my               TEXT,
  name_en               TEXT,
  icon                  TEXT,
  symptoms_th           TEXT,
  closure_criteria_th   TEXT,
  default_followup_days INTEGER CHECK (default_followup_days > 0),
  active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------------
-- Plans — one row per version.
-- ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plans (
  plan_id       TEXT NOT NULL CHECK (plan_id ~ '^[A-Z][A-Z0-9_]*$'),   -- 'T01', later 'NEW_52W'
  version       INTEGER NOT NULL CHECK (version > 0),
  anchor        public.plan_anchor NOT NULL,
  problem_code  TEXT REFERENCES public.problem_types(problem_code),
  title_th      TEXT,
  title_my      TEXT,
  title_en      TEXT,
  status        public.plan_status NOT NULL DEFAULT 'draft',
  note          TEXT,                       -- what changed in this version
  created_by    UUID REFERENCES public.users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  activated_at  TIMESTAMPTZ,
  retired_at    TIMESTAMPTZ,
  PRIMARY KEY (plan_id, version),
  -- A treatment plan (anchored on a case) belongs to exactly one problem; other plans to none.
  CONSTRAINT plans_problem_iff_case CHECK ((anchor = 'case_opened') = (problem_code IS NOT NULL)),
  CONSTRAINT plans_status_dates CHECK (
    (status = 'draft'   AND activated_at IS NULL AND retired_at IS NULL) OR
    (status = 'active'  AND activated_at IS NOT NULL AND retired_at IS NULL) OR
    (status = 'retired' AND retired_at IS NOT NULL)
  )
);

-- One live version per plan.
CREATE UNIQUE INDEX IF NOT EXISTS uq_plans_one_active ON public.plans (plan_id) WHERE status = 'active';
-- One active treatment plan per problem (a reported problem must map to exactly one plan).
CREATE UNIQUE INDEX IF NOT EXISTS uq_plans_one_active_per_problem ON public.plans (problem_code)
  WHERE status = 'active' AND problem_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_plans_problem ON public.plans (problem_code);
CREATE INDEX IF NOT EXISTS idx_plans_created_by ON public.plans (created_by);

-- ---------------------------------------------------------------------------------
-- Plan steps — what to do, and when, relative to the anchor.
-- ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plan_steps (
  step_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id            TEXT NOT NULL,
  version            INTEGER NOT NULL,
  step_code          TEXT NOT NULL CHECK (btrim(step_code) <> ''),  -- 'T01-02', stable across versions
  offset_day         INTEGER NOT NULL CHECK (offset_day >= 0),      -- week 2 = 7
  repeat_every_days  INTEGER CHECK (repeat_every_days > 0),
  repeat_count       INTEGER CHECK (repeat_count > 0),              -- NULL with a repeat = until the case closes
  kind               public.plan_step_kind NOT NULL,
  action_th          TEXT NOT NULL CHECK (btrim(action_th) <> ''),
  action_my          TEXT,
  action_en          TEXT,
  photo_required     BOOLEAN NOT NULL DEFAULT FALSE,
  approval_required  BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY (plan_id, version) REFERENCES public.plans (plan_id, version) ON DELETE CASCADE,
  UNIQUE (plan_id, version, step_code),
  CONSTRAINT plan_steps_repeat_count_needs_interval CHECK (repeat_count IS NULL OR repeat_every_days IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_plan_steps_plan ON public.plan_steps (plan_id, version, offset_day);

-- "#46 or #47": the products a step allows, in preference order. Only for 'apply' steps.
CREATE TABLE IF NOT EXISTS public.plan_step_products (
  step_id     UUID NOT NULL REFERENCES public.plan_steps(step_id) ON DELETE CASCADE,
  product_id  TEXT NOT NULL REFERENCES public.products(product_id),
  rank        SMALLINT NOT NULL CHECK (rank > 0),
  PRIMARY KEY (step_id, product_id),
  UNIQUE (step_id, rank)
);

CREATE INDEX IF NOT EXISTS idx_plan_step_products_product ON public.plan_step_products (product_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_problem_types_updated_at') THEN
    CREATE TRIGGER trg_problem_types_updated_at BEFORE UPDATE ON public.problem_types
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Frozen versions. Only a draft plan's steps and step products may change, and only a
-- draft plan may be deleted. Status moves only forward (draft → active → retired), and
-- only through activate_plan / retire_plan, which keep the dates consistent.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plan_steps_only_in_draft()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_plan TEXT;
  v_version INTEGER;
  v_status public.plan_status;
BEGIN
  IF TG_TABLE_NAME = 'plan_steps' THEN
    v_plan := COALESCE(NEW.plan_id, OLD.plan_id);
    v_version := COALESCE(NEW.version, OLD.version);
  ELSE
    SELECT s.plan_id, s.version INTO v_plan, v_version
    FROM public.plan_steps s WHERE s.step_id = COALESCE(NEW.step_id, OLD.step_id);
  END IF;
  SELECT status INTO v_status FROM public.plans WHERE plan_id = v_plan AND version = v_version;
  -- A cascade from deleting a draft plan finds the plan already gone: allowed.
  IF v_status IS NOT NULL AND v_status <> 'draft' THEN
    RAISE EXCEPTION 'plan % v% is %; only a draft version can be edited', v_plan, v_version, v_status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$$;

CREATE OR REPLACE FUNCTION public.plans_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'plan % v% is %; only a draft version can be deleted', OLD.plan_id, OLD.version, OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  -- UPDATE
  IF (OLD.status = 'active' AND NEW.status = 'draft') OR (OLD.status = 'retired' AND NEW.status <> 'retired') THEN
    RAISE EXCEPTION 'plan % v%: status can only move forward (% → %)', OLD.plan_id, OLD.version, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.anchor IS DISTINCT FROM OLD.anchor OR NEW.problem_code IS DISTINCT FROM OLD.problem_code
      OR NEW.plan_id IS DISTINCT FROM OLD.plan_id OR NEW.version IS DISTINCT FROM OLD.version) THEN
    RAISE EXCEPTION 'plan % v% is %; its anchor and problem are frozen', OLD.plan_id, OLD.version, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_plan_steps_draft_only') THEN
    CREATE TRIGGER trg_plan_steps_draft_only BEFORE INSERT OR UPDATE OR DELETE ON public.plan_steps
      FOR EACH ROW EXECUTE FUNCTION public.plan_steps_only_in_draft();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_plan_step_products_draft_only') THEN
    CREATE TRIGGER trg_plan_step_products_draft_only BEFORE INSERT OR UPDATE OR DELETE ON public.plan_step_products
      FOR EACH ROW EXECUTE FUNCTION public.plan_steps_only_in_draft();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_plans_guard') THEN
    CREATE TRIGGER trg_plans_guard BEFORE UPDATE OR DELETE ON public.plans
      FOR EACH ROW EXECUTE FUNCTION public.plans_guard();
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- activate_plan — make a draft the live version, retiring the current one, atomically.
-- Refuses an empty plan, an inactive problem, and products on non-'apply' steps. Returns
-- the 'apply' steps that have no product yet (e.g. Trichoderma, not in the register) as
-- warnings: they're allowed, and show as blocked to-dos until a product is added.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.activate_plan(p_plan TEXT, p_version INTEGER)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v public.plans;
  v_bad TEXT[];
  v_warn TEXT[];
  v_retired INTEGER;
BEGIN
  -- Serialize activations of the same plan.
  PERFORM pg_advisory_xact_lock(hashtext('plan:' || p_plan));
  SELECT * INTO v FROM public.plans WHERE plan_id = p_plan AND version = p_version FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  IF v.status <> 'draft' THEN
    RETURN jsonb_build_object('error', 'plan_not_draft', 'status', v.status);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plan_steps WHERE plan_id = p_plan AND version = p_version) THEN
    RETURN jsonb_build_object('error', 'plan_empty');
  END IF;
  IF v.problem_code IS NOT NULL
     AND NOT (SELECT active FROM public.problem_types WHERE problem_code = v.problem_code) THEN
    RETURN jsonb_build_object('error', 'problem_inactive', 'problem_code', v.problem_code);
  END IF;

  SELECT array_agg(DISTINCT s.step_code ORDER BY s.step_code) INTO v_bad
  FROM public.plan_steps s JOIN public.plan_step_products sp USING (step_id)
  WHERE s.plan_id = p_plan AND s.version = p_version AND s.kind <> 'apply';
  IF v_bad IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'products_on_non_apply_step', 'steps', to_jsonb(v_bad));
  END IF;

  SELECT array_agg(s.step_code ORDER BY s.step_code) INTO v_warn
  FROM public.plan_steps s
  WHERE s.plan_id = p_plan AND s.version = p_version AND s.kind = 'apply'
    AND NOT EXISTS (SELECT 1 FROM public.plan_step_products sp WHERE sp.step_id = s.step_id);

  UPDATE public.plans SET status = 'retired', retired_at = NOW()
   WHERE plan_id = p_plan AND status = 'active'
  RETURNING version INTO v_retired;

  -- Another plan may hold this problem's active slot (e.g. a renamed plan id).
  BEGIN
    UPDATE public.plans SET status = 'active', activated_at = NOW()
     WHERE plan_id = p_plan AND version = p_version;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'problem_has_active_plan';
  END;

  RETURN jsonb_build_object('plan_id', p_plan, 'version', p_version,
    'retired_version', v_retired, 'apply_steps_without_product', COALESCE(to_jsonb(v_warn), '[]'::jsonb));
EXCEPTION WHEN raise_exception THEN
  -- Undo the retirement above (the sub-transaction rolls back) and report a code.
  IF SQLERRM = 'problem_has_active_plan' THEN
    RETURN jsonb_build_object('error', 'problem_has_active_plan', 'problem_code', v.problem_code);
  END IF;
  RAISE;
END
$$;

-- retire_plan — take a plan out of use without replacing it. Open cases keep their pinned
-- version; new problem reports of that type then have no plan.
CREATE OR REPLACE FUNCTION public.retire_plan(p_plan TEXT, p_version INTEGER)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v public.plans;
BEGIN
  SELECT * INTO v FROM public.plans WHERE plan_id = p_plan AND version = p_version FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  IF v.status <> 'active' THEN
    RETURN jsonb_build_object('error', 'plan_not_active', 'status', v.status);
  END IF;
  UPDATE public.plans SET status = 'retired', retired_at = NOW() WHERE plan_id = p_plan AND version = p_version;
  RETURN jsonb_build_object('plan_id', p_plan, 'version', p_version);
END
$$;

REVOKE EXECUTE ON FUNCTION public.activate_plan(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.retire_plan(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.plan_steps_only_in_draft() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.plans_guard() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------
-- RLS — defense in depth: any signed-in user reads (workers see steps on to-dos), staff write.
-- ---------------------------------------------------------------------------------
ALTER TABLE public.problem_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_step_products ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['problem_types', 'plans', 'plan_steps', 'plan_step_products'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = t || '_read') THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', t || '_read', t);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = t || '_write_staff') THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated '
        'USING ((select public.is_manager()) OR (select public.is_owner())) '
        'WITH CHECK ((select public.is_manager()) OR (select public.is_owner()))', t || '_write_staff', t);
    END IF;
  END LOOP;
END $$;
