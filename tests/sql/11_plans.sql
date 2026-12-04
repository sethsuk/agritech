-- Plans (025): versioned plans, frozen once active, one live version per plan and per problem.
DO $$
DECLARE
  r      jsonb;
  s_apply uuid;
  s_bare  uuid;
  s_insp  uuid;
BEGIN
  INSERT INTO public.products (product_id, name, category, form) VALUES
    ('R901', 'test fungicide A', 'fungicide', 'powder'),
    ('R902', 'test fungicide B', 'fungicide', 'liquid');
  INSERT INTO public.problem_types (problem_code, name_th) VALUES ('Z01', 'ปัญหาทดสอบ');

  -- v1: inspect day 0, apply day 7 (#901 or #902), apply day 14 with no product yet.
  INSERT INTO public.plans (plan_id, version, anchor, problem_code) VALUES ('Z01', 1, 'case_opened', 'Z01');
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'Z01-01', 0, 'inspect', 'ตรวจราก') RETURNING step_id INTO s_insp;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'Z01-02', 7, 'apply', 'พ่นยา') RETURNING step_id INTO s_apply;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'Z01-03', 14, 'apply', 'ชีวภัณฑ์') RETURNING step_id INTO s_bare;
  INSERT INTO public.plan_step_products VALUES (s_apply, 'R901', 1), (s_apply, 'R902', 2);

  -- Products on an inspect step are refused, and nothing changes.
  INSERT INTO public.plan_step_products VALUES (s_insp, 'R901', 1);
  r := public.activate_plan('Z01', 1);
  ASSERT r->>'error' = 'products_on_non_apply_step' AND r->'steps' = '["Z01-01"]'::jsonb, 'inspect step with product: ' || r;
  ASSERT (SELECT status FROM public.plans WHERE plan_id = 'Z01' AND version = 1) = 'draft', 'refused plan changed status';
  DELETE FROM public.plan_step_products WHERE step_id = s_insp;

  -- Activate v1: the apply step without a product comes back as a warning.
  r := public.activate_plan('Z01', 1);
  ASSERT r->>'error' IS NULL, 'v1 refused: ' || r;
  ASSERT r->'apply_steps_without_product' = '["Z01-03"]'::jsonb, 'warning: ' || r;
  ASSERT (SELECT status FROM public.plans WHERE plan_id = 'Z01' AND version = 1) = 'active', 'v1 not active';
  ASSERT public.activate_plan('Z01', 1)->>'error' = 'plan_not_draft', 'activated twice';

  -- An active version is frozen: steps, step products, anchor, and deletion.
  BEGIN
    UPDATE public.plan_steps SET offset_day = 8 WHERE step_id = s_apply;
    ASSERT false, 'edited a step of an active plan';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.plan_step_products VALUES (s_bare, 'R901', 1);
    ASSERT false, 'added a product to an active plan';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'Z01-04', 21, 'inspect', 'x');
    ASSERT false, 'added a step to an active plan';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.plans SET anchor = 'planted', problem_code = NULL WHERE plan_id = 'Z01' AND version = 1;
    ASSERT false, 'changed the anchor of an active plan';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    DELETE FROM public.plans WHERE plan_id = 'Z01' AND version = 1;
    ASSERT false, 'deleted an active plan';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- v2 replaces v1 atomically.
  INSERT INTO public.plans (plan_id, version, anchor, problem_code, note) VALUES ('Z01', 2, 'case_opened', 'Z01', 'add follow-up');
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, repeat_every_days, repeat_count, kind, action_th)
    VALUES ('Z01', 2, 'Z01-01', 0, 7, 3, 'inspect', 'ตรวจราก ทุกสัปดาห์');
  r := public.activate_plan('Z01', 2);
  ASSERT r->>'error' IS NULL AND (r->>'retired_version')::int = 1, 'v2 activation: ' || r;
  ASSERT (SELECT status FROM public.plans WHERE plan_id = 'Z01' AND version = 1) = 'retired', 'v1 not retired';
  ASSERT (SELECT count(*) FROM public.plans WHERE plan_id = 'Z01' AND status = 'active') = 1, 'two active versions';

  -- Retired never comes back; status only moves forward.
  BEGIN
    UPDATE public.plans SET status = 'active', retired_at = NULL WHERE plan_id = 'Z01' AND version = 1;
    ASSERT false, 'revived a retired version';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- A second plan id can't take the same problem's active slot; it stays a draft.
  INSERT INTO public.plans (plan_id, version, anchor, problem_code) VALUES ('Z01B', 1, 'case_opened', 'Z01');
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01B', 1, 'Z01B-01', 0, 'inspect', 'x');
  r := public.activate_plan('Z01B', 1);
  ASSERT r->>'error' = 'problem_has_active_plan', 'second active plan for one problem: ' || r;
  ASSERT (SELECT status FROM public.plans WHERE plan_id = 'Z01B' AND version = 1) = 'draft', 'refused plan not a draft';
  ASSERT (SELECT status FROM public.plans WHERE plan_id = 'Z01' AND version = 2) = 'active', 'refusal disturbed the live plan';

  -- A draft can be deleted, taking its steps with it.
  DELETE FROM public.plans WHERE plan_id = 'Z01B' AND version = 1;
  ASSERT NOT EXISTS (SELECT 1 FROM public.plan_steps WHERE plan_id = 'Z01B'), 'draft steps left behind';

  -- Empty and unknown plans.
  INSERT INTO public.plans (plan_id, version, anchor, problem_code) VALUES ('Z01', 3, 'case_opened', 'Z01');
  ASSERT public.activate_plan('Z01', 3)->>'error' = 'plan_empty', 'empty plan activated';
  ASSERT public.activate_plan('NOPE', 1)->>'error' = 'not_found', 'unknown plan';

  -- An inactive problem can't get a new live plan.
  UPDATE public.problem_types SET active = FALSE WHERE problem_code = 'Z01';
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th) VALUES ('Z01', 3, 'Z01-01', 0, 'inspect', 'x');
  ASSERT public.activate_plan('Z01', 3)->>'error' = 'problem_inactive', 'plan activated for inactive problem';
  UPDATE public.problem_types SET active = TRUE WHERE problem_code = 'Z01';

  -- retire_plan.
  ASSERT public.retire_plan('Z01', 2)->>'error' IS NULL, 'retire refused';
  ASSERT public.retire_plan('Z01', 2)->>'error' = 'plan_not_active', 'retired twice';

  -- Table rules: a case plan needs a problem, other plans must not have one; repeat counts
  -- need an interval.
  BEGIN
    INSERT INTO public.plans (plan_id, version, anchor) VALUES ('Z02', 1, 'case_opened');
    ASSERT false, 'case plan without a problem';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.plans (plan_id, version, anchor, problem_code) VALUES ('NEW_TEST', 1, 'planted', 'Z01');
    ASSERT false, 'stage plan with a problem';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO public.plans (plan_id, version, anchor) VALUES ('NEW_TEST', 1, 'planted');
  BEGIN
    INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, repeat_count, kind, action_th)
    VALUES ('NEW_TEST', 1, 'N01', 0, 3, 'other', 'x');
    ASSERT false, 'repeat_count without an interval';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Server-only RPCs.
  ASSERT NOT has_function_privilege('authenticated', 'public.activate_plan(text, integer)', 'EXECUTE'), 'users can activate plans';
  ASSERT NOT has_function_privilege('anon', 'public.retire_plan(text, integer)', 'EXECUTE'), 'anon can retire plans';
END $$;
