-- Case logic: what submit / correct / void do for case logs (T-023), and the manager's case
-- RPCs (T-024). Design: docs/features/tree-cases-and-care-plans.md. Re-runnable (CREATE OR
-- REPLACE). The hooks are called from 014's submit_task_log / correct_task_log /
-- void_task_log, which already hold the tree lock; the manager RPCs take it themselves.
--
-- Case task types (task_definitions seeded in supabase/seed/01, inactive until the worker UI
-- for them ships — T-026):
--   problem_report        form: problem_code, severity ('1'..'4')          → opens a case
--   case_inspection       form: severity, propose_close                    → an 'inspect' step
--   treatment_application form: product_id, product_amount, product_unit   → an 'apply' step
--   case_checklist        form: done                                       → an 'other' step
-- A log's case/step/occurrence come from the submission (bound by the form token), never
-- from form_data; the product comes from form_data and is copied, FK-checked, into
-- task_logs.product_* (also on correction rows).

-- Severity '1'..'4' from a form value, or NULL.
CREATE OR REPLACE FUNCTION public.case_severity_of(p_value TEXT)
RETURNS SMALLINT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_value ~ '^[1-4]$' THEN p_value::smallint END
$$;

-- A case's current severity: its latest live inspection's, else what it was opened with.
-- p_exclude leaves one log out (the one being submitted/corrected), to compare against.
CREATE OR REPLACE FUNCTION public.case_current_severity(p_case UUID, p_exclude UUID DEFAULT NULL)
RETURNS SMALLINT LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (SELECT public.case_severity_of(l.form_data->>'severity')
       FROM public.effective_case_logs l
      WHERE l.case_id = p_case AND l.task_type = 'case_inspection'
        AND l.log_id IS DISTINCT FROM p_exclude
        AND public.case_severity_of(l.form_data->>'severity') IS NOT NULL
      ORDER BY l.submitted_at DESC LIMIT 1),
    (SELECT opened_severity FROM public.cases WHERE case_id = p_case))
$$;

-- The case a log belongs to: its case_id, or the case a problem report opened.
CREATE OR REPLACE FUNCTION public.case_of_log(p_root_id UUID)
RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (SELECT case_id FROM public.task_logs WHERE log_id = p_root_id),
    (SELECT case_id FROM public.cases WHERE source_log_id = p_root_id))
$$;

-- The product fields of a treatment form, checked: required, allowed for the step, verified,
-- positive amount and a unit. {} when fine, else {error, …}.
CREATE OR REPLACE FUNCTION public.case_check_product(p_form JSONB, p_step UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_product TEXT := NULLIF(p_form->>'product_id', '');
  v_status  public.product_status;
BEGIN
  IF v_product IS NULL THEN
    RETURN jsonb_build_object('error', 'product_required');
  END IF;
  SELECT status INTO v_status FROM public.products WHERE product_id = v_product;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'product_not_allowed', 'product_id', v_product);
  END IF;
  IF p_step IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.plan_step_products WHERE step_id = p_step AND product_id = v_product) THEN
    RETURN jsonb_build_object('error', 'product_not_allowed', 'product_id', v_product);
  END IF;
  -- Master rule S02: an unconfirmed product (or rate) is never applied.
  IF v_status <> 'verified' THEN
    RETURN jsonb_build_object('error', 'product_unverified', 'product_id', v_product);
  END IF;
  IF NOT ((p_form->>'product_amount') ~ '^\d+(\.\d+)?$' AND (p_form->>'product_amount')::numeric > 0)
     OR NULLIF(btrim(p_form->>'product_unit'), '') IS NULL THEN
    RETURN jsonb_build_object('error', 'invalid_product_amount');
  END IF;
  RETURN '{}'::jsonb;
END
$$;

-- ---------------------------------------------------------------------------------
-- case_check_submit — the case rules for a new submission, before it is inserted.
-- Returns {} or {error, …}. The caller holds the tree lock.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.case_check_submit(p JSONB)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_type  TEXT := p->>'task_type';
  v_tree  TEXT := p->>'tree_id';
  v_form  JSONB := COALESCE(p->'form_data', '{}'::jsonb);
  v_case  public.cases;
  v_step  public.plan_steps;
  v_occ   INTEGER;
  v_code  TEXT;
  v_live  UUID;
  v_case_id UUID;
  v_step_id UUID;
  v_check JSONB;
BEGIN
  BEGIN
    v_case_id := NULLIF(p->>'case_id', '')::uuid;
    v_step_id := NULLIF(p->>'step_id', '')::uuid;
    v_occ     := NULLIF(p->>'occurrence', '')::int;
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('error', 'bad_request');
  END;

  IF v_type = 'problem_report' THEN
    IF v_case_id IS NOT NULL OR v_step_id IS NOT NULL THEN
      RETURN jsonb_build_object('error', 'bad_request');
    END IF;
    v_code := v_form->>'problem_code';
    IF NOT EXISTS (SELECT 1 FROM public.problem_types WHERE problem_code = v_code AND active) THEN
      RETURN jsonb_build_object('error', 'invalid_problem');
    END IF;
    IF public.case_severity_of(v_form->>'severity') IS NULL THEN
      RETURN jsonb_build_object('error', 'invalid_severity');
    END IF;
    SELECT case_id INTO v_live FROM public.cases
     WHERE tree_id = v_tree AND problem_code = v_code AND status IN ('open', 'closure_proposed');
    IF FOUND THEN
      RETURN jsonb_build_object('error', 'case_already_open', 'case_id', v_live);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.plans WHERE problem_code = v_code AND status = 'active') THEN
      RETURN jsonb_build_object('error', 'problem_has_no_plan', 'problem_code', v_code);
    END IF;
    RETURN '{}'::jsonb;
  END IF;

  IF v_type NOT IN ('case_inspection', 'treatment_application', 'case_checklist') THEN
    -- Ordinary task: must not claim a case.
    IF v_case_id IS NOT NULL OR v_step_id IS NOT NULL THEN
      RETURN jsonb_build_object('error', 'bad_request');
    END IF;
    RETURN '{}'::jsonb;
  END IF;

  -- A case task: the case must be live on this tree.
  IF v_case_id IS NULL THEN
    RETURN jsonb_build_object('error', 'case_required');
  END IF;
  SELECT * INTO v_case FROM public.cases WHERE case_id = v_case_id;
  IF NOT FOUND OR v_case.tree_id <> v_tree OR v_case.status NOT IN ('open', 'closure_proposed') THEN
    RETURN jsonb_build_object('error', 'case_not_open');
  END IF;

  IF v_step_id IS NOT NULL THEN
    SELECT * INTO v_step FROM public.plan_steps WHERE step_id = v_step_id;
    IF NOT FOUND OR v_step.plan_id <> v_case.plan_id OR v_step.version <> v_case.plan_version THEN
      RETURN jsonb_build_object('error', 'step_not_in_plan');
    END IF;
    IF (v_step.kind = 'inspect' AND v_type <> 'case_inspection')
       OR (v_step.kind = 'apply' AND v_type <> 'treatment_application')
       OR (v_step.kind = 'other' AND v_type <> 'case_checklist') THEN
      RETURN jsonb_build_object('error', 'step_kind_mismatch', 'kind', v_step.kind);
    END IF;
    -- Occurrence 0 is the first due date; repeats are 1..repeat_count (any, if open-ended).
    IF v_occ IS NULL OR v_occ < 0
       OR (v_step.repeat_every_days IS NULL AND v_occ <> 0)
       OR (v_step.repeat_count IS NOT NULL AND v_occ > v_step.repeat_count) THEN
      RETURN jsonb_build_object('error', 'invalid_occurrence');
    END IF;
    -- Master rule S04: the same step occurrence is done once (a voided record frees it).
    IF EXISTS (SELECT 1 FROM public.effective_case_logs
               WHERE case_id = v_case_id AND step_id = v_step_id AND occurrence = v_occ) THEN
      RETURN jsonb_build_object('error', 'step_already_done');
    END IF;
  ELSIF v_occ IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'bad_request');
  END IF;

  IF v_type = 'case_inspection' AND public.case_severity_of(v_form->>'severity') IS NULL THEN
    RETURN jsonb_build_object('error', 'invalid_severity');
  END IF;
  IF v_type = 'treatment_application' THEN
    v_check := public.case_check_product(v_form, v_step_id);
    IF v_check ? 'error' THEN
      RETURN v_check;
    END IF;
  END IF;
  RETURN '{}'::jsonb;
END
$$;

-- ---------------------------------------------------------------------------------
-- case_after_submit — consequences of an inserted case log, same transaction. Returns the
-- log's case id (NULL for non-case logs).
--   problem_report  → open the case on the problem's active plan; alert tier 2 (tier 1 at
--                     severity ≥ 3) — "plan starts immediately, manager is told" (TH tab 1).
--   case_inspection → worse than before and ≥ 3: tier-1 'case_worsening' (master rule S10);
--                     propose_close: open → closure_proposed + tier-3 alert for the manager.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.case_after_submit(p_log UUID)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
  v_log  public.task_logs;
  v_case UUID;
  v_sev  SMALLINT;
  v_prev SMALLINT;
  v_plan public.plans;
BEGIN
  SELECT * INTO v_log FROM public.task_logs WHERE log_id = p_log;

  IF v_log.task_type = 'problem_report' THEN
    v_sev := public.case_severity_of(v_log.form_data->>'severity');
    SELECT * INTO v_plan FROM public.plans
     WHERE problem_code = v_log.form_data->>'problem_code' AND status = 'active';
    INSERT INTO public.cases (tree_id, problem_code, plan_id, plan_version, opened_at, opened_by,
                              opened_severity, source_log_id)
    VALUES (v_log.tree_id, v_plan.problem_code, v_plan.plan_id, v_plan.version, v_log.submitted_at,
            v_log.worker_id, v_sev, v_log.log_id)
    RETURNING case_id INTO v_case;
    INSERT INTO public.alerts (tier, category, subtype, tree_id, worker_id, triggered_by_log_id)
    VALUES (CASE WHEN v_sev >= 3 THEN 'tier_1' ELSE 'tier_2' END::alert_tier,
            'farm_health', 'case_opened', v_log.tree_id, v_log.worker_id, v_log.log_id);
    RETURN v_case;
  END IF;

  IF v_log.case_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_log.task_type = 'case_inspection' THEN
    v_sev  := public.case_severity_of(v_log.form_data->>'severity');
    v_prev := public.case_current_severity(v_log.case_id, v_log.log_id);
    IF v_sev >= 3 AND v_sev > v_prev THEN
      INSERT INTO public.alerts (tier, category, subtype, tree_id, worker_id, triggered_by_log_id)
      VALUES ('tier_1', 'farm_health', 'case_worsening', v_log.tree_id, v_log.worker_id, v_log.log_id);
    END IF;
    IF COALESCE(v_log.form_data->>'propose_close', 'false') = 'true' THEN
      UPDATE public.cases SET status = 'closure_proposed' WHERE case_id = v_log.case_id AND status = 'open';
      IF FOUND THEN
        INSERT INTO public.alerts (tier, category, subtype, tree_id, worker_id, triggered_by_log_id)
        VALUES ('tier_3', 'farm_health', 'case_closure_proposed', v_log.tree_id, v_log.worker_id, v_log.log_id);
      END IF;
    END IF;
  END IF;
  RETURN v_log.case_id;
END
$$;

-- ---------------------------------------------------------------------------------
-- case_check_correct — the case rules for a correction. A report's problem is locked (void
-- and re-report instead); severity must stay 1–4; a treatment's product is re-checked
-- against its step. Returns {} or {error, …}.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.case_check_correct(p_root public.task_logs, p_form JSONB)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_eff JSONB;
BEGIN
  IF p_root.task_type = 'problem_report' THEN
    SELECT form_data INTO v_eff FROM public.effective_task_logs WHERE log_id = p_root.log_id;
    IF (p_form->>'problem_code') IS DISTINCT FROM (v_eff->>'problem_code') THEN
      RETURN jsonb_build_object('error', 'locked_field', 'field', 'problem_code');
    END IF;
    IF public.case_severity_of(p_form->>'severity') IS NULL THEN
      RETURN jsonb_build_object('error', 'invalid_severity');
    END IF;
  ELSIF p_root.task_type = 'case_inspection' THEN
    IF public.case_severity_of(p_form->>'severity') IS NULL THEN
      RETURN jsonb_build_object('error', 'invalid_severity');
    END IF;
  ELSIF p_root.task_type = 'treatment_application' THEN
    RETURN public.case_check_product(p_form, p_root.step_id);
  END IF;
  RETURN '{}'::jsonb;
END
$$;

-- After a correction: a report's corrected severity becomes the case's opening severity.
-- (A corrected inspection changes the current severity by itself — it's derived.)
CREATE OR REPLACE FUNCTION public.case_after_correct(p_root public.task_logs, p_form JSONB)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_root.task_type = 'problem_report' THEN
    UPDATE public.cases SET opened_severity = public.case_severity_of(p_form->>'severity')
     WHERE source_log_id = p_root.log_id;
  END IF;
END
$$;

-- ---------------------------------------------------------------------------------
-- Voiding. A problem report can be voided only while its case has no other live logs
-- (they'd be orphaned — like a bloom with fruit counts); voiding it cancels the case.
-- Voiding a step log just frees that step occurrence (effective_case_logs drops it).
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.case_check_void(p_root public.task_logs)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_case UUID;
BEGIN
  IF p_root.task_type = 'problem_report' THEN
    SELECT case_id INTO v_case FROM public.cases WHERE source_log_id = p_root.log_id;
    IF EXISTS (SELECT 1 FROM public.effective_case_logs WHERE case_id = v_case) THEN
      RETURN jsonb_build_object('error', 'case_has_activity');
    END IF;
  END IF;
  RETURN '{}'::jsonb;
END
$$;

CREATE OR REPLACE FUNCTION public.case_after_void(p_root public.task_logs, p_actor UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_root.task_type = 'problem_report' THEN
    UPDATE public.cases
       SET status = 'cancelled', closed_at = NOW(), closed_by = p_actor,
           close_note = COALESCE(close_note, p_reason)
     WHERE source_log_id = p_root.log_id AND status IN ('open', 'closure_proposed');
  END IF;
END
$$;

-- ---------------------------------------------------------------------------------
-- Manager case RPCs (T-024). Each locks the tree row first, like every tree write, and
-- returns {case_id} or {error}. Only staff call these (API routes use requireStaff); a
-- worker can propose closing but never resolve (master rule S08).
-- ---------------------------------------------------------------------------------

-- Live alerts raised by a case's logs (its report and step logs).
CREATE OR REPLACE FUNCTION public.case_close_alerts(p_case UUID, p_by UUID, p_action TEXT, p_note TEXT)
RETURNS VOID LANGUAGE sql AS $$
  UPDATE public.alerts a
     SET status = 'resolved', resolution_action_taken = p_action,
         resolution_resolved_at = NOW(), resolution_resolved_by = p_by,
         resolution_notes = COALESCE(p_note, a.resolution_notes)
   WHERE a.status IN ('open', 'reviewed') AND a.subtype LIKE 'case\_%'
     AND a.triggered_by_log_id IN (
       SELECT source_log_id FROM public.cases WHERE case_id = p_case
       UNION ALL
       SELECT log_id FROM public.task_logs WHERE case_id = p_case)
$$;

CREATE OR REPLACE FUNCTION public.manager_open_case(
  p_tree TEXT, p_problem TEXT, p_severity SMALLINT, p_by UUID, p_note TEXT DEFAULT NULL,
  p_opened_at TIMESTAMPTZ DEFAULT NULL, p_reopens UUID DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_plan public.plans;
  v_case UUID;
BEGIN
  PERFORM 1 FROM public.trees WHERE tree_id = p_tree AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'tree_not_active');
  END IF;
  IF p_severity IS NULL OR p_severity NOT BETWEEN 1 AND 4 THEN
    RETURN jsonb_build_object('error', 'invalid_severity');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.problem_types WHERE problem_code = p_problem AND active) THEN
    RETURN jsonb_build_object('error', 'invalid_problem');
  END IF;
  SELECT case_id INTO v_case FROM public.cases
   WHERE tree_id = p_tree AND problem_code = p_problem AND status IN ('open', 'closure_proposed');
  IF FOUND THEN
    RETURN jsonb_build_object('error', 'case_already_open', 'case_id', v_case);
  END IF;
  SELECT * INTO v_plan FROM public.plans WHERE problem_code = p_problem AND status = 'active';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'problem_has_no_plan', 'problem_code', p_problem);
  END IF;
  IF p_reopens IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.cases WHERE case_id = p_reopens AND tree_id = p_tree
         AND problem_code = p_problem AND status = 'resolved') THEN
    RETURN jsonb_build_object('error', 'case_not_resolved');
  END IF;
  INSERT INTO public.cases (tree_id, problem_code, plan_id, plan_version, opened_at, opened_by,
                            opened_severity, close_note, reopens_case_id)
  VALUES (p_tree, p_problem, v_plan.plan_id, v_plan.version, COALESCE(p_opened_at, NOW()), p_by,
          p_severity, NULL, p_reopens)
  RETURNING case_id INTO v_case;
  RETURN jsonb_build_object('case_id', v_case, 'plan_id', v_plan.plan_id, 'plan_version', v_plan.version);
END
$$;

-- resolve: the tree is better (master acceptance test AT10). From open or closure_proposed.
CREATE OR REPLACE FUNCTION public.manager_resolve_case(p_case UUID, p_by UUID, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v public.cases;
BEGIN
  SELECT * INTO v FROM public.cases WHERE case_id = p_case;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v.tree_id FOR UPDATE;
  SELECT * INTO v FROM public.cases WHERE case_id = p_case FOR UPDATE;
  IF v.status NOT IN ('open', 'closure_proposed') THEN
    RETURN jsonb_build_object('error', 'case_not_open', 'status', v.status);
  END IF;
  UPDATE public.cases SET status = 'resolved', closed_at = NOW(), closed_by = p_by, close_note = p_note
   WHERE case_id = p_case;
  PERFORM public.case_close_alerts(p_case, p_by, 'case_resolved', p_note);
  RETURN jsonb_build_object('case_id', p_case);
END
$$;

-- continue: a proposed closure is rejected; treatment goes on.
CREATE OR REPLACE FUNCTION public.manager_continue_case(p_case UUID, p_by UUID, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v public.cases;
BEGIN
  SELECT * INTO v FROM public.cases WHERE case_id = p_case;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v.tree_id FOR UPDATE;
  SELECT * INTO v FROM public.cases WHERE case_id = p_case FOR UPDATE;
  IF v.status <> 'closure_proposed' THEN
    RETURN jsonb_build_object('error', 'case_not_closure_proposed', 'status', v.status);
  END IF;
  UPDATE public.cases SET status = 'open' WHERE case_id = p_case;
  UPDATE public.alerts
     SET status = 'resolved', resolution_action_taken = 'case_continued',
         resolution_resolved_at = NOW(), resolution_resolved_by = p_by, resolution_notes = p_note
   WHERE status IN ('open', 'reviewed') AND subtype = 'case_closure_proposed'
     AND triggered_by_log_id IN (SELECT log_id FROM public.task_logs WHERE case_id = p_case);
  RETURN jsonb_build_object('case_id', p_case);
END
$$;

-- cancel: opened by mistake. Its logs stay (append-only); the to-dos disappear.
CREATE OR REPLACE FUNCTION public.manager_cancel_case(p_case UUID, p_by UUID, p_note TEXT)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v public.cases;
BEGIN
  IF NULLIF(btrim(p_note), '') IS NULL THEN
    RETURN jsonb_build_object('error', 'reason_required');
  END IF;
  SELECT * INTO v FROM public.cases WHERE case_id = p_case;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v.tree_id FOR UPDATE;
  SELECT * INTO v FROM public.cases WHERE case_id = p_case FOR UPDATE;
  IF v.status NOT IN ('open', 'closure_proposed') THEN
    RETURN jsonb_build_object('error', 'case_not_open', 'status', v.status);
  END IF;
  UPDATE public.cases SET status = 'cancelled', closed_at = NOW(), closed_by = p_by, close_note = p_note
   WHERE case_id = p_case;
  PERFORM public.case_close_alerts(p_case, p_by, 'case_cancelled', p_note);
  RETURN jsonb_build_object('case_id', p_case);
END
$$;

-- relapse: the same problem is back after a resolved case (master Workflow RESOLVED → OPEN):
-- a NEW case on the problem's current plan, pointing at the old one.
CREATE OR REPLACE FUNCTION public.manager_relapse_case(p_case UUID, p_severity SMALLINT, p_by UUID, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v public.cases;
BEGIN
  SELECT * INTO v FROM public.cases WHERE case_id = p_case;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  IF v.status <> 'resolved' THEN
    RETURN jsonb_build_object('error', 'case_not_resolved', 'status', v.status);
  END IF;
  RETURN public.manager_open_case(v.tree_id, v.problem_code, p_severity, p_by, p_note, NULL, p_case);
END
$$;

-- Everything here is server-only.
REVOKE EXECUTE ON FUNCTION public.case_severity_of(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_current_severity(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_of_log(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_check_product(JSONB, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_check_submit(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_after_submit(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_check_correct(public.task_logs, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_after_correct(public.task_logs, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_check_void(public.task_logs) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_after_void(public.task_logs, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.case_close_alerts(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_open_case(TEXT, TEXT, SMALLINT, UUID, TEXT, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_resolve_case(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_continue_case(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_cancel_case(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_relapse_case(UUID, SMALLINT, UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- 018 (which pins search_path on every function) sorts before this file, so pin here too.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
      AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', r.sig);
  END LOOP;
END $$;
