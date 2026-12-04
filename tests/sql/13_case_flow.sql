-- Case flow (027 + 014 hooks): a problem report opens a case; step logs are checked against
-- the case's plan (kind, occurrence, duplicates, products); corrections and voids keep the
-- rules; inspections escalate or propose closing; managers resolve / continue / cancel /
-- relapse / open cases.
CREATE FUNCTION pg_temp.csubmit(task_type text, form jsonb, secs int,
                                case_id uuid DEFAULT NULL, step_id uuid DEFAULT NULL, occ int DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task_type || '_v1', 'task_type', task_type,
    'worker_id', pg_temp.worker(),
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form,
    'case_id', case_id, 'step_id', step_id, 'occurrence', occ))
$$;

CREATE FUNCTION pg_temp.err(r jsonb) RETURNS text LANGUAGE sql AS $$ SELECT r->>'error' $$;

DO $$
DECLARE
  v_mgr   uuid := (SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1);
  s_insp  uuid; s_apply uuid; s_other uuid; s_rep uuid;
  r       jsonb;
  v_case  uuid;
  v_case2 uuid;
  v_report uuid;
  v_treat uuid;
  v_n     int;
  l       public.effective_case_logs;
BEGIN
  -- Products: R901 verified, R902 unverified, R903 verified but not on the step.
  INSERT INTO public.products (product_id, name, category, form, farm_rate) VALUES
    ('R901', 'test A', 'fungicide', 'powder', '40 g / 20 L'),
    ('R902', 'test B', 'fungicide', 'liquid', NULL),
    ('R903', 'test C', 'fertilizer', 'granule', '1 kg');
  INSERT INTO public.product_doses
    SELECT p, s, 1, 'L' FROM unnest(ARRAY['R901', 'R903']) p, unnest(enum_range(NULL::public.tree_size_class)) s;
  ASSERT public.verify_product('R901', v_mgr)->>'error' IS NULL, 'verify R901';
  ASSERT public.verify_product('R903', v_mgr)->>'error' IS NULL, 'verify R903';

  INSERT INTO public.problem_types (problem_code, name_th) VALUES ('Z01', 'ทดสอบ'), ('Z02', 'ไม่มีแผน');
  INSERT INTO public.plans (plan_id, version, anchor, problem_code) VALUES ('Z01', 1, 'case_opened', 'Z01');
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'Z01-01', 0, 'inspect', 'ตรวจราก') RETURNING step_id INTO s_insp;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'Z01-02', 7, 'apply', 'พ่นยา') RETURNING step_id INTO s_apply;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'Z01-03', 14, 'other', 'ตัดกิ่ง') RETURNING step_id INTO s_other;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, repeat_every_days, repeat_count, kind, action_th)
    VALUES ('Z01', 1, 'Z01-04', 7, 7, 2, 'inspect', 'ตรวจซ้ำ') RETURNING step_id INTO s_rep;
  INSERT INTO public.plan_step_products VALUES (s_apply, 'R901', 1), (s_apply, 'R902', 2);
  ASSERT public.activate_plan('Z01', 1)->>'error' IS NULL, 'activate Z01';

  -- ---- Problem report ------------------------------------------------------------
  ASSERT pg_temp.err(pg_temp.csubmit('problem_report', '{"problem_code":"NOPE","severity":"2"}', 1)) = 'invalid_problem', 'unknown problem';
  ASSERT pg_temp.err(pg_temp.csubmit('problem_report', '{"problem_code":"Z01","severity":"5"}', 1)) = 'invalid_severity', 'severity 5';
  ASSERT pg_temp.err(pg_temp.csubmit('problem_report', '{"problem_code":"Z02","severity":"1"}', 1)) = 'problem_has_no_plan', 'no plan';

  r := pg_temp.csubmit('problem_report', '{"problem_code":"Z01","severity":"2"}', 10);
  ASSERT r->>'error' IS NULL AND r->>'case_id' IS NOT NULL, 'report refused: ' || r;
  v_case := (r->>'case_id')::uuid; v_report := (r->>'log_id')::uuid;
  ASSERT (SELECT status = 'open' AND opened_severity = 2 AND plan_id = 'Z01' AND plan_version = 1
                 AND source_log_id = v_report AND opened_at = now() + interval '10 seconds'
            FROM public.cases WHERE case_id = v_case), 'case not opened as expected';
  ASSERT (SELECT tier FROM public.alerts WHERE triggered_by_log_id = v_report AND subtype = 'case_opened') = 'tier_2',
    'severity-2 report should raise a tier-2 alert';
  r := pg_temp.csubmit('problem_report', '{"problem_code":"Z01","severity":"1"}', 11);
  ASSERT r->>'error' = 'case_already_open' AND (r->>'case_id')::uuid = v_case, 'second report: ' || r;

  -- ---- Step logs: case, kind, occurrence, duplicates --------------------------------
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"2"}', 20)) = 'case_required', 'no case';
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"2"}', 20, v_case, s_apply, 0)) = 'step_kind_mismatch', 'kind';
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"2"}', 20, v_case, s_insp, 1)) = 'invalid_occurrence', 'occ on one-off';
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{}', 20, v_case, s_insp, 0)) = 'invalid_severity', 'no severity';
  ASSERT pg_temp.err(pg_temp.csubmit('pest_inspection', '{"severity":"none"}', 20, v_case)) = 'bad_request', 'ordinary task with a case';
  r := pg_temp.csubmit('case_inspection', '{"severity":"2"}', 21, v_case, s_insp, 0);
  ASSERT r->>'error' IS NULL AND (r->>'case_id')::uuid = v_case, 'inspection refused: ' || r;
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"2"}', 22, v_case, s_insp, 0)) = 'step_already_done', 'duplicate';

  -- Repeats: Z01-04 is due 3 times (occurrences 0, 1, 2).
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"2"}', 23, v_case, s_rep, 2)) IS NULL, 'repeat occ 2';
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"2"}', 24, v_case, s_rep, 3)) = 'invalid_occurrence', 'repeat occ 3';

  ASSERT pg_temp.err(pg_temp.csubmit('case_checklist', '{"done":true}', 25, v_case, s_other, 0)) IS NULL, 'checklist step';

  -- ---- Treatment products ----------------------------------------------------------
  ASSERT pg_temp.err(pg_temp.csubmit('treatment_application', '{}', 30, v_case, s_apply, 0)) = 'product_required', 'no product';
  ASSERT pg_temp.err(pg_temp.csubmit('treatment_application',
    '{"product_id":"R902","product_amount":"2","product_unit":"L"}', 30, v_case, s_apply, 0)) = 'product_unverified', 'unverified';
  ASSERT pg_temp.err(pg_temp.csubmit('treatment_application',
    '{"product_id":"R903","product_amount":"2","product_unit":"L"}', 30, v_case, s_apply, 0)) = 'product_not_allowed', 'not on step';
  ASSERT pg_temp.err(pg_temp.csubmit('treatment_application',
    '{"product_id":"R901","product_amount":"0","product_unit":"L"}', 30, v_case, s_apply, 0)) = 'invalid_product_amount', 'zero';
  r := pg_temp.csubmit('treatment_application', '{"product_id":"R901","product_amount":"2","product_unit":"L"}', 31, v_case, s_apply, 0);
  ASSERT r->>'error' IS NULL, 'treatment refused: ' || r;
  v_treat := (r->>'log_id')::uuid;
  ASSERT (SELECT product_id = 'R901' AND product_amount = 2 AND product_unit = 'L' FROM public.task_logs WHERE log_id = v_treat),
    'product columns not written';

  -- Correction: product re-checked; corrected amount wins.
  ASSERT pg_temp.err(pg_temp.correct(v_treat, '{"product_id":"R902","product_amount":"2","product_unit":"L"}')) = 'product_unverified',
    'correction to an unverified product';
  ASSERT pg_temp.err(pg_temp.correct(v_treat, '{"product_id":"R901","product_amount":"3","product_unit":"L"}')) IS NULL, 'correction refused';
  SELECT * INTO l FROM public.effective_case_logs WHERE log_id = v_treat;
  ASSERT l.product_amount = 3 AND l.step_id = s_apply AND l.occurrence = 0, 'corrected amount not effective';

  -- Void frees the step occurrence.
  ASSERT pg_temp.err(pg_temp.void(v_treat)) IS NULL, 'void refused';
  ASSERT pg_temp.err(pg_temp.csubmit('treatment_application', '{"product_id":"R901","product_amount":"2","product_unit":"L"}', 32, v_case, s_apply, 0)) IS NULL,
    'step not freed by void';

  -- ---- Inspections: escalate, propose closing --------------------------------------
  ASSERT public.case_current_severity(v_case) = 2, 'current severity 2';
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"4"}', 40, v_case)) IS NULL, 'ad-hoc inspection';
  ASSERT public.case_current_severity(v_case) = 4, 'current severity 4';
  ASSERT EXISTS (SELECT 1 FROM public.alerts WHERE tree_id = 'ZQ1-1' AND subtype = 'case_worsening' AND tier = 'tier_1'), 'no worsening alert';

  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"1","propose_close":true}', 41, v_case)) IS NULL, 'propose close';
  ASSERT (SELECT status FROM public.cases WHERE case_id = v_case) = 'closure_proposed', 'not closure_proposed';
  ASSERT EXISTS (SELECT 1 FROM public.alerts WHERE tree_id = 'ZQ1-1' AND subtype = 'case_closure_proposed' AND status = 'open'),
    'no closure alert';
  -- Work can continue while a closure is proposed.
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"1"}', 42, v_case, s_rep, 0)) IS NULL, 'step during proposal';

  -- ---- Manager: continue, resolve; report can't be voided with activity --------------
  ASSERT pg_temp.err(public.manager_continue_case(v_case, v_mgr, 'not yet')) IS NULL, 'continue';
  ASSERT (SELECT status FROM public.cases WHERE case_id = v_case) = 'open', 'continue did not reopen';
  ASSERT NOT EXISTS (SELECT 1 FROM public.alerts WHERE tree_id = 'ZQ1-1' AND subtype = 'case_closure_proposed' AND status = 'open'),
    'closure alert left open';
  ASSERT pg_temp.err(public.manager_continue_case(v_case, v_mgr)) = 'case_not_closure_proposed', 'continue twice';

  ASSERT pg_temp.err(pg_temp.void(v_report)) = 'case_has_activity', 'report voided under activity';

  -- Correcting the report: problem locked, severity updates the opening severity.
  ASSERT pg_temp.err(pg_temp.correct(v_report, '{"problem_code":"Z02","severity":"2"}')) = 'locked_field', 'problem not locked';
  ASSERT pg_temp.err(pg_temp.correct(v_report, '{"problem_code":"Z01","severity":"3"}')) IS NULL, 'report correction';
  ASSERT (SELECT opened_severity FROM public.cases WHERE case_id = v_case) = 3, 'opening severity not corrected';

  ASSERT pg_temp.err(public.manager_resolve_case(v_case, v_mgr, 'recovered')) IS NULL, 'resolve';
  ASSERT (SELECT status = 'resolved' AND closed_by = v_mgr FROM public.cases WHERE case_id = v_case), 'not resolved';
  ASSERT NOT EXISTS (SELECT 1 FROM public.alerts WHERE tree_id = 'ZQ1-1' AND subtype LIKE 'case\_%' AND status IN ('open', 'reviewed')),
    'case alerts left open after resolve';
  ASSERT pg_temp.err(pg_temp.csubmit('case_inspection', '{"severity":"1"}', 50, v_case, s_rep, 1)) = 'case_not_open', 'log on a resolved case';
  ASSERT pg_temp.err(public.manager_resolve_case(v_case, v_mgr)) = 'case_not_open', 'resolve twice';

  -- ---- Relapse, cancel ---------------------------------------------------------------
  r := public.manager_relapse_case(v_case, 1::smallint, v_mgr, 'back again');
  ASSERT r->>'error' IS NULL, 'relapse: ' || r;
  v_case2 := (r->>'case_id')::uuid;
  ASSERT (SELECT reopens_case_id = v_case AND status = 'open' AND source_log_id IS NULL FROM public.cases WHERE case_id = v_case2), 'relapse case';
  ASSERT pg_temp.err(public.manager_relapse_case(v_case2, 1::smallint, v_mgr)) = 'case_not_resolved', 'relapse of an open case';
  ASSERT pg_temp.err(public.manager_cancel_case(v_case2, v_mgr, ' ')) = 'reason_required', 'cancel without reason';
  ASSERT pg_temp.err(public.manager_cancel_case(v_case2, v_mgr, 'opened by mistake')) IS NULL, 'cancel';
  ASSERT (SELECT status FROM public.cases WHERE case_id = v_case2) = 'cancelled', 'not cancelled';

  -- ---- A report voided before any work cancels its case --------------------------------
  r := pg_temp.csubmit('problem_report', '{"problem_code":"Z01","severity":"1"}', 60);
  v_case := (r->>'case_id')::uuid; v_report := (r->>'log_id')::uuid;
  ASSERT pg_temp.err(pg_temp.void(v_report)) IS NULL, 'void of a fresh report';
  ASSERT (SELECT status FROM public.cases WHERE case_id = v_case) = 'cancelled', 'voided report left its case open';

  -- ---- manager_open_case ---------------------------------------------------------------
  ASSERT pg_temp.err(public.manager_open_case('ZQ1-1', 'Z01', 9::smallint, v_mgr)) = 'invalid_severity', 'open sev 9';
  ASSERT pg_temp.err(public.manager_open_case('NOPE', 'Z01', 1::smallint, v_mgr)) = 'tree_not_active', 'open on unknown tree';
  ASSERT pg_temp.err(public.manager_open_case('ZQ1-1', 'Z02', 1::smallint, v_mgr)) = 'problem_has_no_plan', 'open without plan';
  r := public.manager_open_case('ZQ1-1', 'Z01', 2::smallint, v_mgr, NULL, now() - interval '3 days');
  ASSERT r->>'error' IS NULL, 'manager open: ' || r;
  ASSERT (SELECT opened_at FROM public.cases WHERE case_id = (r->>'case_id')::uuid) = now() - interval '3 days', 'backdated open';
  ASSERT pg_temp.err(public.manager_open_case('ZQ1-1', 'Z01', 2::smallint, v_mgr)) = 'case_already_open', 'open twice';

  -- Rollups still match a rebuild after all of the above.
  SELECT count(*) INTO v_n FROM public.daily_log_counts WHERE zone = 'Z';
  PERFORM public.rollup_rebuild();
  ASSERT (SELECT count(*) FROM public.daily_log_counts WHERE zone = 'Z') = v_n, 'rollups drifted';

  -- Server-only.
  ASSERT NOT has_function_privilege('authenticated', 'public.manager_resolve_case(uuid, uuid, text)', 'EXECUTE'), 'users can resolve cases';
  ASSERT NOT has_function_privilege('anon', 'public.case_check_submit(jsonb)', 'EXECUTE'), 'anon can call case_check_submit';
END $$;
