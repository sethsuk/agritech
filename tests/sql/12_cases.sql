-- Cases (026): one live case per problem per tree, fixed identity, plan must match the
-- problem, closed cases name who closed them; task_logs case/product columns and the
-- effective_case_logs view (corrections apply, voids remove).
CREATE FUNCTION pg_temp.case_log(p_case uuid, p_step uuid, p_occ int, p_product text, p_amount numeric,
                                 p_root uuid DEFAULT NULL, p_kind text DEFAULT NULL)
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.task_logs (tree_id, task_def_id, task_type, worker_id, submitted_at, form_opened_at,
    qr_scanned_at, qr_value, form_data, photo_required, photo_requirement_reason, validation_status,
    case_id, step_id, occurrence, product_id, product_amount, product_unit,
    correction_of_log_id, correction_type, correction_reason)
  SELECT 'ZQ1-1', task_def_id, task_type, pg_temp.worker(), now(), now(), now(), 'QR_ZQ1-1_v1', '{}'::jsonb,
    FALSE, 'none', 'passed',
    CASE WHEN p_root IS NULL THEN p_case END, CASE WHEN p_root IS NULL THEN p_step END,
    CASE WHEN p_root IS NULL THEN p_occ END,
    p_product, p_amount, CASE WHEN p_amount IS NOT NULL THEN 'L' END,
    p_root, p_kind, CASE WHEN p_kind IS NOT NULL THEN 'sql test' END
  FROM public.task_definitions ORDER BY task_def_id LIMIT 1
  RETURNING log_id
$$;

DO $$
DECLARE
  v_by    uuid := (SELECT id FROM public.users ORDER BY created_at LIMIT 1);
  v_case  uuid;
  v_case2 uuid;
  v_step  uuid;
  v_log   uuid;
  v_log2  uuid;
  e       public.effective_case_logs;
BEGIN
  INSERT INTO public.products (product_id, name, category, form) VALUES
    ('R901', 'test A', 'fungicide', 'powder'), ('R902', 'test B', 'fungicide', 'liquid');
  INSERT INTO public.problem_types (problem_code, name_th) VALUES ('Z01', 'ทดสอบ 1'), ('Z02', 'ทดสอบ 2');
  INSERT INTO public.plans (plan_id, version, anchor, problem_code) VALUES ('Z01', 1, 'case_opened', 'Z01'),
                                                                         ('Z02', 1, 'case_opened', 'Z02');
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'Z01-01', 7, 'apply', 'พ่นยา') RETURNING step_id INTO v_step;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z02', 1, 'Z02-01', 0, 'inspect', 'ตรวจ');
  PERFORM public.activate_plan('Z01', 1);
  PERFORM public.activate_plan('Z02', 1);

  INSERT INTO public.cases (tree_id, problem_code, plan_id, plan_version, opened_at, opened_by, opened_severity)
  VALUES ('ZQ1-1', 'Z01', 'Z01', 1, now(), v_by, 2) RETURNING case_id INTO v_case;

  -- One live case per problem per tree; a different problem is fine.
  BEGIN
    INSERT INTO public.cases (tree_id, problem_code, plan_id, plan_version, opened_at, opened_by, opened_severity)
    VALUES ('ZQ1-1', 'Z01', 'Z01', 1, now(), v_by, 1);
    ASSERT false, 'second live case for the same problem';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  INSERT INTO public.cases (tree_id, problem_code, plan_id, plan_version, opened_at, opened_by, opened_severity)
  VALUES ('ZQ1-1', 'Z02', 'Z02', 1, now(), v_by, 1) RETURNING case_id INTO v_case2;

  -- The plan must be the treatment plan for the case's problem.
  BEGIN
    INSERT INTO public.cases (tree_id, problem_code, plan_id, plan_version, opened_at, opened_by, opened_severity)
    VALUES ('ZQ1-1', 'Z02', 'Z01', 1, now(), v_by, 1);
    ASSERT false, 'case opened on another problem''s plan';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Severity is 1–4.
  BEGIN
    UPDATE public.cases SET opened_severity = 5 WHERE case_id = v_case;
    ASSERT false, 'severity 5 accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Identity is fixed.
  BEGIN
    UPDATE public.cases SET opened_at = now() - interval '1 day' WHERE case_id = v_case;
    ASSERT false, 'case open date changed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Closing needs who and when; after closing, the same problem can be opened again.
  BEGIN
    UPDATE public.cases SET status = 'resolved' WHERE case_id = v_case2;
    ASSERT false, 'resolved without closed_at/closed_by';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE public.cases SET status = 'resolved', closed_at = now(), closed_by = v_by WHERE case_id = v_case2;
  INSERT INTO public.cases (tree_id, problem_code, plan_id, plan_version, opened_at, opened_by, opened_severity, reopens_case_id)
  VALUES ('ZQ1-1', 'Z02', 'Z02', 1, now(), v_by, 1, v_case2);

  -- Log shape: a step needs a case and an occurrence; an amount needs a product and unit.
  BEGIN
    PERFORM pg_temp.case_log(NULL, v_step, 0, NULL, NULL);
    ASSERT false, 'step without a case';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM pg_temp.case_log(v_case, v_step, NULL, NULL, NULL);
    ASSERT false, 'step without an occurrence';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.task_logs (tree_id, task_def_id, task_type, worker_id, submitted_at, form_opened_at,
      qr_scanned_at, qr_value, form_data, photo_required, photo_requirement_reason, validation_status, product_amount)
    SELECT 'ZQ1-1', task_def_id, task_type, pg_temp.worker(), now(), now(), now(), 'x', '{}', FALSE, 'none', 'passed', 2
    FROM public.task_definitions LIMIT 1;
    ASSERT false, 'amount without a product';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- effective_case_logs: one row per live case record, with the latest corrected product.
  v_log := pg_temp.case_log(v_case, v_step, 0, 'R901', 2);
  SELECT * INTO e FROM public.effective_case_logs WHERE log_id = v_log;
  ASSERT e.case_id = v_case AND e.step_id = v_step AND e.occurrence = 0, 'case identity not exposed';
  ASSERT e.product_id = 'R901' AND e.product_amount = 2, 'original product not exposed';

  PERFORM pg_temp.case_log(NULL, NULL, NULL, 'R902', 3, v_log, 'correction');
  SELECT * INTO e FROM public.effective_case_logs WHERE log_id = v_log;
  ASSERT e.product_id = 'R902' AND e.product_amount = 3, 'correction not applied: ' || e.product_id;
  ASSERT e.case_id = v_case AND e.occurrence = 0, 'correction lost the case identity';
  ASSERT (SELECT count(*) FROM public.effective_case_logs WHERE case_id = v_case) = 1, 'correction counted twice';

  PERFORM pg_temp.case_log(NULL, NULL, NULL, NULL, NULL, v_log, 'void');
  ASSERT NOT EXISTS (SELECT 1 FROM public.effective_case_logs WHERE log_id = v_log), 'voided record still live';

  -- Logs without a case don't appear.
  v_log2 := pg_temp.case_log(NULL, NULL, NULL, NULL, NULL);
  ASSERT NOT EXISTS (SELECT 1 FROM public.effective_case_logs WHERE log_id = v_log2), 'non-case log in view';

  -- A plan version with cases can't be deleted (and active ones are frozen anyway).
  BEGIN
    DELETE FROM public.plans WHERE plan_id = 'Z01';
    ASSERT false, 'deleted a plan with cases';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL;
  END;

  -- Direct inserts above bypassed the rollups; keep the rolled-back state consistent.
  PERFORM public.rollup_rebuild();
END $$;
