-- care_todos (028): due dates from the case's open date, repeats up to today + 7, states,
-- blocked reasons, doses by tree size; a log ticks a to-do off, a void restores it, closing the
-- case or retiring the tree removes them.
CREATE FUNCTION pg_temp.todo(code text, occ int DEFAULT 0) RETURNS public.care_todos LANGUAGE sql AS
$$ SELECT * FROM public.care_todos WHERE tree_id = 'ZQ1-1' AND step_code = code AND occurrence = occ $$;

CREATE FUNCTION pg_temp.csubmit(task_type text, form jsonb, case_id uuid, step_id uuid, occ int)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task_type || '_v1', 'task_type', task_type,
    'worker_id', pg_temp.worker(), 'submitted_at', now(), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form,
    'case_id', case_id, 'step_id', step_id, 'occurrence', occ))
$$;

DO $$
DECLARE
  v_mgr  uuid := (SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1);
  today  date := (now() AT TIME ZONE 'Asia/Bangkok')::date;
  -- Open the case 10 Bangkok days ago, at Bangkok noon (so the anchor date is exact).
  opened timestamptz := (((now() AT TIME ZONE 'Asia/Bangkok')::date - 10) + time '12:00') AT TIME ZONE 'Asia/Bangkok';
  v_case uuid;
  s_a uuid; s_b uuid; s_e uuid;
  t   public.care_todos;
  r   jsonb;
  v_size public.tree_size_class := public.tree_size_class_for('2020-01-01', (now() AT TIME ZONE 'Asia/Bangkok')::date);
BEGIN
  INSERT INTO public.products (product_id, name, category, form, farm_rate, measure_hint) VALUES
    ('R901', 'verified A', 'fungicide', 'powder', '40 g / 20 L', '3 ช้อน'),
    ('R902', 'unverified B', 'fungicide', 'liquid', NULL, NULL);
  INSERT INTO public.product_doses
    SELECT 'R901', s, CASE s WHEN 'small' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, 'L'
    FROM unnest(enum_range(NULL::public.tree_size_class)) s;
  PERFORM public.verify_product('R901', v_mgr);

  INSERT INTO public.problem_types (problem_code, name_th) VALUES ('Z01', 'ทดสอบ');
  INSERT INTO public.plans (plan_id, version, anchor, problem_code) VALUES ('Z01', 1, 'case_opened', 'Z01');
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'A', 0, 'inspect', 'ตรวจ') RETURNING step_id INTO s_a;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th)
    VALUES ('Z01', 1, 'B', 7, 'apply', 'พ่นยา A หรือ B') RETURNING step_id INTO s_b;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th) VALUES
    ('Z01', 1, 'C', 7, 'apply', 'ยา B เท่านั้น'),
    ('Z01', 1, 'D', 3, 'apply', 'ไตรโคเดอร์มา (ยังไม่มีในทะเบียน)'),
    ('Z01', 1, 'F', 30, 'other', 'ไกลเกินไป'),
    ('Z01', 1, 'T', 10, 'inspect', 'วันนี้');
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, repeat_every_days, kind, action_th)
    VALUES ('Z01', 1, 'E', 0, 7, 'inspect', 'ทุกสัปดาห์') RETURNING step_id INTO s_e;
  INSERT INTO public.plan_steps (plan_id, version, step_code, offset_day, kind, action_th, approval_required)
    VALUES ('Z01', 1, 'G', 14, 'inspect', 'ต้องอนุมัติ', TRUE);
  INSERT INTO public.plan_step_products VALUES (s_b, 'R901', 1), (s_b, 'R902', 2);
  INSERT INTO public.plan_step_products
    SELECT step_id, 'R902', 1 FROM public.plan_steps WHERE plan_id = 'Z01' AND step_code = 'C';
  PERFORM public.activate_plan('Z01', 1);

  r := public.manager_open_case('ZQ1-1', 'Z01', 2::smallint, v_mgr, NULL, opened);
  ASSERT r->>'error' IS NULL, 'open: ' || r;
  v_case := (r->>'case_id')::uuid;

  -- Due dates and states.
  t := pg_temp.todo('A');
  ASSERT t.due_on = today - 10 AND t.state = 'overdue' AND t.blocked_reason IS NULL, 'A: ' || row_to_json(t);
  t := pg_temp.todo('T');
  ASSERT t.due_on = today AND t.state = 'due', 'T due today: ' || row_to_json(t);
  ASSERT pg_temp.todo('F') IS NULL, 'F (day 30) should be outside the 7-day window';

  -- Apply steps: products with this tree's dose; blocked reasons.
  t := pg_temp.todo('B');
  ASSERT t.state = 'overdue' AND t.blocked_reason IS NULL, 'B: ' || row_to_json(t);
  ASSERT jsonb_array_length(t.products) = 2 AND t.products->0->>'product_id' = 'R901'
     AND t.products->0->>'measure_hint' = '3 ช้อน', 'B products: ' || t.products;
  ASSERT t.size_class = v_size AND (t.products->0->>'dose_amount')::numeric =
         CASE v_size WHEN 'small' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, 'dose for size ' || v_size;
  ASSERT (pg_temp.todo('C')).blocked_reason = 'product_unverified', 'C should be blocked (unverified only)';
  ASSERT (pg_temp.todo('D')).blocked_reason = 'no_product', 'D should be blocked (no product)';
  ASSERT (pg_temp.todo('G')).blocked_reason = 'awaiting_approval' AND (pg_temp.todo('G')).state = 'upcoming', 'G';

  -- Open-ended repeat: occurrences due at −10, −3, +4 days; +11 is beyond the window.
  ASSERT (SELECT array_agg(occurrence ORDER BY occurrence) FROM public.care_todos WHERE case_id = v_case AND step_code = 'E')
       = ARRAY[0, 1, 2], 'E occurrences';
  ASSERT (pg_temp.todo('E', 2)).due_on = today + 4 AND (pg_temp.todo('E', 2)).state = 'upcoming', 'E occ 2';

  -- Doing the work ticks it off; voiding brings it back.
  r := pg_temp.csubmit('case_inspection', '{"severity":"2"}', v_case, s_a, 0);
  ASSERT r->>'error' IS NULL, 'log A: ' || r;
  ASSERT pg_temp.todo('A') IS NULL, 'A still listed after logging';
  PERFORM pg_temp.void((r->>'log_id')::uuid);
  ASSERT (pg_temp.todo('A')).step_id IS NOT NULL, 'A not back after void';

  r := pg_temp.csubmit('case_inspection', '{"severity":"2"}', v_case, s_e, 1);
  ASSERT pg_temp.todo('E', 1) IS NULL AND (pg_temp.todo('E', 0)).step_id IS NOT NULL, 'only E occ 1 should be done';

  r := pg_temp.csubmit('treatment_application', '{"product_id":"R901","product_amount":"2","product_unit":"L"}', v_case, s_b, 0);
  ASSERT r->>'error' IS NULL AND pg_temp.todo('B') IS NULL, 'B not ticked off: ' || r;

  -- A retired product drops out of the list.
  UPDATE public.products SET status = 'retired' WHERE product_id = 'R902';
  ASSERT (pg_temp.todo('C')).blocked_reason = 'no_product', 'retired product still offered';

  -- Retired tree, then closed case: nothing left.
  UPDATE public.trees SET status = 'retired' WHERE tree_id = 'ZQ1-1';
  ASSERT NOT EXISTS (SELECT 1 FROM public.care_todos WHERE case_id = v_case), 'retired tree has to-dos';
  UPDATE public.trees SET status = 'active' WHERE tree_id = 'ZQ1-1';
  PERFORM public.manager_resolve_case(v_case, v_mgr, 'done');
  ASSERT NOT EXISTS (SELECT 1 FROM public.care_todos WHERE case_id = v_case), 'resolved case has to-dos';
END $$;
