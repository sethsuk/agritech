-- 038/039 + p_sides: the staff hierarchy (owner, Dec 2026). A supervisor's readers are
-- limited to their zone sides; admins count as staff in the care-plan rules.

DO $$
BEGIN
  ASSERT 'admin' = ANY(enum_range(NULL::public.user_role)::text[]), 'user_role has admin';
  ASSERT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'zone_sides'), 'users.zone_sides';
  ASSERT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workers' AND column_name = 'supervisor_id'), 'workers.supervisor_id';
  -- Only the new signatures remain (no ambiguous overloads).
  ASSERT (SELECT count(*) FROM pg_proc WHERE proname = 'dashboard_snapshot' AND pronamespace = 'public'::regnamespace) = 1, 'one dashboard_snapshot';
  ASSERT (SELECT count(*) FROM pg_proc WHERE proname = 'fruit_by_grade' AND pronamespace = 'public'::regnamespace) = 1, 'one fruit_by_grade';
  ASSERT (SELECT count(*) FROM pg_proc WHERE proname = 'log_total' AND pronamespace = 'public'::regnamespace) = 1, 'one log_total';
END $$;

-- dashboard_snapshot(p_sides): every list keeps only those zone sides; NULL = the farm.
DO $$
DECLARE snap jsonb; snap_all jsonb; k text; bad int;
BEGIN
  PERFORM pg_temp.submit('problem_report_v1', 'problem_report', '{"problem_type":"root_rot","location":["root"],"severity":"3","photo_spot":"x"}', 10);
  PERFORM pg_temp.submit('soil_acidity_check_v1', 'soil_acidity_check', '{"ph":6,"moisture":40}', 20);

  snap := public.dashboard_snapshot(3, ARRAY['ZL']);
  FOREACH k IN ARRAY ARRAY['zones', 'logCounts', 'fruit', 'staleCounts', 'staleTrees', 'overdueSets', 'problems', 'overdueProblems', 'recentLogs', 'alerts'] LOOP
    SELECT count(*) INTO bad FROM jsonb_array_elements(snap->k) e WHERE (e->>'zone') || (e->>'side') IS DISTINCT FROM 'ZL';
    ASSERT bad = 0, k || ' has rows outside ZL';
  END LOOP;
  ASSERT jsonb_array_length(snap->'zones') = 1, 'ZL only in zones';
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(snap->'problems') e WHERE e->>'zone' = 'Z'), 'the ZL problem is there';
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(snap->'alerts') e WHERE e->>'tree_id' = 'ZQ1-1'), 'the ZL alert is there';

  -- A zone side with nothing in it, and an empty scope, show nothing.
  snap := public.dashboard_snapshot(3, ARRAY['ZR']);
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(snap->'problems') e WHERE e->>'zone' = 'Z' AND e->>'side' = 'L'), 'ZR scope hides ZL';
  snap := public.dashboard_snapshot(3, ARRAY[]::text[]);
  ASSERT jsonb_array_length(snap->'zones') = 0 AND jsonb_array_length(snap->'problems') = 0
     AND jsonb_array_length(snap->'alerts') = 0, 'empty scope = nothing';

  -- NULL = the whole farm, including alerts with no tree.
  snap_all := public.dashboard_snapshot(3);
  ASSERT jsonb_array_length(snap_all->'zones') > 1 OR (SELECT count(DISTINCT zone || side) FROM public.trees WHERE status = 'active') = 1, 'whole farm';
  ASSERT jsonb_array_length(snap_all->'alerts') >= jsonb_array_length(public.dashboard_snapshot(3, ARRAY['ZL'])->'alerts'), 'farm has at least as many alerts';
END $$;

-- fruit_by_grade / log_total take the same scope.
DO $$
DECLARE s uuid;
BEGIN
  s := (pg_temp.submit('bloom_log_v1', 'bloom_log', '{"color":"red","flower_count":9}', 1)->>'set_id')::uuid;
  PERFORM pg_temp.submit('harvest_log_v1', 'harvest', jsonb_build_object('set_id', s, 'grade_counts', '{"A":4}'::jsonb), 2);
  ASSERT public.log_total(NULL, NULL, NULL, NULL, NULL, NULL, ARRAY['ZL'])
       = (SELECT count(*) FROM public.effective_task_logs WHERE zone = 'Z' AND side = 'L'), 'log_total in ZL';
  ASSERT public.log_total(NULL, NULL, NULL, NULL, NULL, NULL, ARRAY['ZR'])
       = (SELECT count(*) FROM public.effective_task_logs WHERE zone = 'Z' AND side = 'R'), 'log_total in ZR';
  ASSERT public.log_total(NULL, NULL, NULL, NULL, NULL, NULL, ARRAY[]::text[]) = 0, 'empty scope counts nothing';
  ASSERT (public.fruit_by_grade(NULL, NULL, NULL, NULL, NULL, ARRAY['ZL'])->>'A')::int
       = (SELECT COALESCE(SUM(n), 0) FROM public.daily_fruit WHERE zone = 'Z' AND side = 'L' AND grade = 'A'), 'fruit in ZL';
  ASSERT public.fruit_by_grade(NULL, NULL, NULL, NULL, NULL, ARRAY[]::text[]) = '{}'::jsonb, 'no fruit in an empty scope';
END $$;

-- An admin counts as staff in the care-plan rules: a staff-only step is theirs to log, and
-- their PH-08 "gone" counts at once (no supervisor confirmation).
DO $$
DECLARE
  a uuid; w uuid := pg_temp.worker(); s uuid; p public.care_plans; r jsonb; t record;
BEGIN
  -- Make the fixture worker's account an admin for this (rolled-back) test.
  a := (SELECT w2.worker_id FROM public.workers w2 JOIN public.users u ON u.id = w2.worker_id WHERE u.role = 'worker' ORDER BY w2.created_at LIMIT 1);
  ASSERT a IS NOT NULL, 'need a worker account to promote';
  UPDATE public.users SET role = 'admin' WHERE id = a;

  -- Last pick of every open set on the tree (an earlier block left one open) starts the plan.
  PERFORM pg_temp.submit('bloom_log_v1', 'bloom_log', '{"color":"blue","flower_count":5}', 30);
  FOR s IN SELECT set_id FROM public.sets WHERE tree_id = 'ZQ1-1' AND closed_at IS NULL LOOP
    PERFORM pg_temp.submit('harvest_log_v1', 'harvest', jsonb_build_object('set_id', s, 'grade_counts', '{"A":1}'::jsonb, 'final_pick', true), 31);
  END LOOP;
  SELECT * INTO p FROM public.care_plans WHERE tree_id = 'ZQ1-1' AND plan_type_id = 'post_harvest' AND status = 'open';
  ASSERT p.plan_id IS NOT NULL, 'last pick started a plan';
  UPDATE public.care_plans SET day0 = day0 - 20 WHERE plan_id = p.plan_id;

  r := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'care_group_v1', 'task_type', 'care_group',
    'worker_id', a, 'plan_id', p.plan_id, 'plan_step_id', 'PH-01',
    'submitted_at', now() + interval '40 seconds', 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'QR_ZQ1-1_v1', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"health_group":"B"}'::jsonb));
  ASSERT r->>'error' IS NULL, 'an admin logs a staff-only step: ' || r;

  r := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'care_pest_check_v1', 'task_type', 'care_pest_check',
    'worker_id', a, 'plan_id', p.plan_id, 'plan_step_id', 'PH-08',
    'submitted_at', now() + interval '41 seconds', 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'QR_ZQ1-1_v1', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"found":["none"],"outcome":"clear"}'::jsonb));
  ASSERT r->>'error' IS NULL, 'admin pest check logged: ' || r;
  SELECT * INTO t FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-08';
  ASSERT t.done, 'an admin''s "gone" counts at once';
END $$;
