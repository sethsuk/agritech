-- A manager can open a problem case themselves, without a worker's report — used to start
-- cases for the problems the tree survey already recorded (scripts/open-survey-cases.ts).
-- The case's plan starts at p_at; its severity is on the 'open' action. No alert: the
-- manager is the one opening it. Re-runnable.

-- 024 created the actions table before 'open' existed; widen its CHECK.
ALTER TABLE public.problem_case_actions DROP CONSTRAINT IF EXISTS problem_case_actions_action_check;
ALTER TABLE public.problem_case_actions ADD CONSTRAINT problem_case_actions_action_check
  CHECK (action IN ('open', 'set_severity', 'set_problem_type', 'extend', 'close', 'reopen'));

CREATE OR REPLACE FUNCTION public.manager_open_case(
  p_tree TEXT, p_problem_type TEXT, p_severity INTEGER, p_actor UUID, p_note TEXT DEFAULT NULL,
  p_at TIMESTAMPTZ DEFAULT NOW()
) RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_case UUID;
BEGIN
  PERFORM 1 FROM public.trees WHERE tree_id = p_tree AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'tree_not_found');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.problem_types WHERE problem_type_id = p_problem_type AND active) THEN
    RETURN jsonb_build_object('error', 'invalid_problem_type');
  END IF;
  IF p_severity IS NULL OR p_severity NOT BETWEEN 1 AND 4 THEN
    RETURN jsonb_build_object('error', 'bad_request');
  END IF;
  IF EXISTS (SELECT 1 FROM public.problem_cases WHERE tree_id = p_tree AND problem_type_id = p_problem_type
             AND status IN ('open', 'ready_to_close')) THEN
    RETURN jsonb_build_object('error', 'problem_already_open', 'problem_type', p_problem_type);
  END IF;

  INSERT INTO public.problem_cases (tree_id, problem_type_id, opened_at, plan_started_at)
  VALUES (p_tree, p_problem_type, p_at, p_at)
  RETURNING case_id INTO v_case;
  INSERT INTO public.problem_case_actions (case_id, action, actor, at, severity, problem_type_id, note)
  VALUES (v_case, 'open', p_actor, p_at, p_severity, p_problem_type, p_note);
  RETURN jsonb_build_object('case_id', v_case);
END
$$;

REVOKE EXECUTE ON FUNCTION public.manager_open_case(TEXT, TEXT, INTEGER, UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
