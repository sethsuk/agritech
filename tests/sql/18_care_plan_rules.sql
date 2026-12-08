-- Care plan rules from the Dec 2026 review: undoing a last pick cancels its untouched plan;
-- a late last pick keeps a plan still under way (and alerts); retired trees drop off the
-- to-dos; steps can't be logged before their window; a worker's PH-08 "gone" alerts the
-- supervisor until confirmed; the /today per-tree list.

INSERT INTO public.trees (tree_id, qr_code, lat, long, zone, side, row_num, position, planted_date, variety)
VALUES ('ZQ1-2', 'QR_ZQ1-2_v1', 18.75, 98.95, 'Z', 'L', 1, 2, '2020-01-01', 'Monthong');

CREATE FUNCTION pg_temp.role_worker(r text) RETURNS uuid LANGUAGE sql AS $$
  SELECT w.worker_id FROM public.workers w JOIN public.users u ON u.id = w.worker_id
  WHERE u.role::text = r ORDER BY w.created_at LIMIT 1
$$;
CREATE FUNCTION pg_temp.log(tree text, who uuid, task_def text, form jsonb, secs int, plan uuid DEFAULT NULL, step text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', tree, 'task_def_id', task_def, 'task_type',
      CASE task_def WHEN 'bloom_log_v1' THEN 'bloom_log' WHEN 'harvest_log_v1' THEN 'harvest' ELSE replace(task_def, '_v1', '') END,
    'worker_id', who, 'plan_id', plan, 'plan_step_id', step,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_' || tree || '_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;
CREATE FUNCTION pg_temp.open_plan(tree text) RETURNS public.care_plans LANGUAGE sql AS
$$ SELECT * FROM public.care_plans WHERE tree_id = tree AND plan_type_id = 'post_harvest' AND status = 'open' $$;

DO $$
DECLARE
  w uuid := pg_temp.role_worker('worker');
  m uuid := pg_temp.role_worker('manager');
  s uuid; h jsonb; p public.care_plans; r jsonb; gone uuid; today jsonb;
BEGIN
  -- 1. Voiding the last pick cancels the plan it started (nothing logged on it yet).
  s := (pg_temp.log('ZQ1-1', w, 'bloom_log_v1', '{"color":"red","flower_count":5}', 1)->>'set_id')::uuid;
  h := pg_temp.log('ZQ1-1', w, 'harvest_log_v1', jsonb_build_object('set_id', s, 'grade_counts', '{"A":5}'::jsonb), 2);
  p := pg_temp.open_plan('ZQ1-1');
  ASSERT p.plan_id IS NOT NULL, 'last pick started a plan';
  ASSERT public.void_task_log((h->>'log_id')::uuid, m, TRUE, 'wrong tree')->>'error' IS NULL, 'void harvest';
  ASSERT (SELECT outcome FROM public.care_plans WHERE plan_id = p.plan_id) = 'cancelled', 'plan cancelled with the void';
  PERFORM public.manager_set_failed(s, TRUE); -- the void reopened that set; close it to go on

  -- …and a correction: unticking "last pick" on a partial harvest cancels; re-ticking restarts.
  s := (pg_temp.log('ZQ1-1', w, 'bloom_log_v1', '{"color":"blue","flower_count":9}', 3)->>'set_id')::uuid;
  h := pg_temp.log('ZQ1-1', w, 'harvest_log_v1', jsonb_build_object('set_id', s, 'grade_counts', '{"A":2}'::jsonb, 'final_pick', true), 4);
  ASSERT (pg_temp.open_plan('ZQ1-1')).plan_id IS NOT NULL, 'final pick started a plan';
  r := public.correct_task_log((h->>'log_id')::uuid, m, TRUE, jsonb_build_object('set_id', s, 'grade_counts', '{"A":2}'::jsonb), '{}', 'not the last');
  ASSERT r->>'error' IS NULL, 'correct: ' || r;
  ASSERT (pg_temp.open_plan('ZQ1-1')).plan_id IS NULL, 'unticking last pick cancels the plan';
  PERFORM public.correct_task_log((h->>'log_id')::uuid, m, TRUE, jsonb_build_object('set_id', s, 'grade_counts', '{"A":2}'::jsonb, 'final_pick', true), '{}', 'it was');
  ASSERT (pg_temp.open_plan('ZQ1-1')).start_log_id = (h->>'log_id')::uuid, 're-ticking restarts it';

  -- 2. A late last pick keeps a plan still under way, and alerts the supervisor.
  PERFORM public.manager_start_care_plan(m, 'post_harvest', ((now() AT TIME ZONE 'Asia/Bangkok')::date - 20), 'ZQ1-2');
  p := pg_temp.open_plan('ZQ1-2');
  s := (pg_temp.log('ZQ1-2', w, 'bloom_log_v1', '{"color":"red","flower_count":3}', 5)->>'set_id')::uuid;
  h := pg_temp.log('ZQ1-2', w, 'harvest_log_v1', jsonb_build_object('set_id', s, 'grade_counts', '{"A":3}'::jsonb), 6);
  ASSERT (pg_temp.open_plan('ZQ1-2')).plan_id = p.plan_id, 'plan under way kept';
  ASSERT EXISTS (SELECT 1 FROM public.alerts WHERE triggered_by_log_id = (h->>'log_id')::uuid AND subtype = 'care_plan_kept' AND tier = 'tier_2'), 'care_plan_kept alert';

  -- 3. Steps can't be logged before their window; PH-08 "gone" alerts until confirmed.
  ASSERT pg_temp.log('ZQ1-2', w, 'care_task_v1', '{}', 7, p.plan_id, 'PH-11')->>'error' = 'step_not_started', 'PH-11 not yet';
  r := pg_temp.log('ZQ1-2', w, 'care_pest_check_v1', '{"found":["none"],"outcome":"clear"}', 8, p.plan_id, 'PH-08');
  ASSERT r->>'error' IS NULL, 'PH-08 gone: ' || r;
  gone := (r->>'log_id')::uuid;
  ASSERT EXISTS (SELECT 1 FROM public.alerts WHERE triggered_by_log_id = gone AND subtype = 'care_step_gone' AND status = 'open'), 'gone alert';
  -- /today: a worker doesn't see the waiting step; a supervisor does.
  today := public.today_plan_trees(FALSE, '{Z}', 30);
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(today->'rows') x WHERE x->'top'->>'step_id' = 'PH-08' AND x->>'tree_id' = 'ZQ1-2'), 'worker: no waiting PH-08';
  ASSERT (SELECT (x->>'ownZone')::boolean FROM jsonb_array_elements(today->'rows') x WHERE x->>'tree_id' = 'ZQ1-2'), 'own zone marked';
  ASSERT (public.today_plan_trees(TRUE, '{}', 1000)->>'total')::int >= 1, 'staff total';
  ASSERT public.manager_care_step_action(p.plan_id, 'PH-08', m, 'confirm_clear')->>'error' IS NULL, 'confirm';
  ASSERT (SELECT status FROM public.alerts WHERE triggered_by_log_id = gone AND subtype = 'care_step_gone') = 'resolved', 'alert resolved';

  -- 4. A retired tree's plan drops off the to-dos.
  UPDATE public.trees SET status = 'retired' WHERE tree_id = 'ZQ1-2';
  ASSERT NOT EXISTS (SELECT 1 FROM public.care_todos WHERE tree_id = 'ZQ1-2'), 'retired tree: no to-dos';
END $$;
