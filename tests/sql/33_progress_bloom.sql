-- The owner's Staff page numbers (zone_problem_progress) and the Bloom page (bloom_progress), 042.

DO $$
DECLARE
  p0 public.zone_problem_progress; p1 public.zone_problem_progress; c uuid; b jsonb; zl jsonb; st jsonb;
BEGIN
  SELECT * INTO p0 FROM public.zone_problem_progress WHERE zone = 'Z' AND side = 'L';

  -- A waiting report, and a sorted problem whose plan started 10 days ago.
  PERFORM pg_temp.report_case('{"severity":"2","photo_spot":["x"]}', 5);
  c := (pg_temp.report_case('{"problem_type":"root_rot","severity":"2","photo_spot":["x"]}', 10)->>'case_id')::uuid;
  UPDATE public.problem_cases SET plan_started_at = now() - interval '10 days', opened_at = now() - interval '10 days' WHERE case_id = c;
  -- Day-0 step done today → late; day-28 step done today → on time.
  PERFORM public.submit_task_log(jsonb_build_object('tree_id', 'ZQ1-1', 'task_def_id', 'problem_treat_v1', 'task_type', 'problem_treat',
    'worker_id', pg_temp.staff(), 'case_id', c, 'step_id', 'root_rot_w1', 'submitted_at', now() + interval '20 seconds',
    'form_opened_at', now(), 'qr_scanned_at', now(), 'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"product":"none","photo_mix":"x"}'::jsonb));
  PERFORM public.submit_task_log(jsonb_build_object('tree_id', 'ZQ1-1', 'task_def_id', 'problem_treat_v1', 'task_type', 'problem_treat',
    'worker_id', pg_temp.staff(), 'case_id', c, 'step_id', 'root_rot_w5', 'submitted_at', now() + interval '30 seconds',
    'form_opened_at', now(), 'qr_scanned_at', now(), 'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"product":"R20","photo_mix":"x"}'::jsonb));

  SELECT * INTO p1 FROM public.zone_problem_progress WHERE zone = 'Z' AND side = 'L';
  ASSERT p1.live = p0.live + 1, 'live + 1';
  ASSERT p1.new_reports = p0.new_reports + 1, 'new report + 1';
  ASSERT p1.overdue_visits > p0.overdue_visits, 'overdue visits rose';
  ASSERT p1.late_30d = p0.late_30d + 1 AND p1.on_time_30d = p0.on_time_30d + 1, 'on time / late';

  PERFORM public.manager_case_action(c, pg_temp.staff(), 'close', NULL, NULL, 'https://x/c.jpg');
  ASSERT (SELECT closed_30d FROM public.zone_problem_progress WHERE zone = 'Z' AND side = 'L') = p0.closed_30d + 1, 'closed + 1';

  -- Bloom: a season with nothing recorded sits at first bloom; after ribbons each group
  -- sits at its ribbon stage until a group stage is recorded.
  PERFORM public.submit_task_log(jsonb_build_object('tree_id', 'ZQ1-1', 'task_def_id', 'bloom_log_v1', 'task_type', 'bloom_log',
    'worker_id', pg_temp.staff(), 'submitted_at', now() + interval '40 seconds', 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', '{}'::jsonb));
  b := public.bloom_progress(ARRAY['ZL']);
  ASSERT jsonb_array_length(b) = 1, 'scoped to ZL: ' || b;
  zl := b->0;
  SELECT s INTO st FROM jsonb_array_elements(zl->'stages') s WHERE s->>'stage_id' = 'bloom';
  ASSERT (st->>'trees')::int >= 1 AND EXISTS (SELECT 1 FROM jsonb_array_elements(st->'items') i WHERE i->>'tree_id' = 'ZQ1-1'),
    'tree at first bloom: ' || zl;

  PERFORM pg_temp.group_on('ZQ1-1', 'red', 12, 50);
  PERFORM pg_temp.group_on('ZQ1-1', 'yellow', 8, 60);
  zl := public.bloom_progress(ARRAY['ZL'])->0;
  SELECT s INTO st FROM jsonb_array_elements(zl->'stages') s WHERE s->>'stage_id' = 'last_thinning';
  ASSERT (SELECT count(*) FROM jsonb_array_elements(st->'items') i WHERE i->>'tree_id' = 'ZQ1-1') = 2, 'two groups at ribbons: ' || zl;
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(zl->'stages') s, jsonb_array_elements(s->'items') i
                     WHERE s->>'stage_id' = 'bloom' AND i->>'tree_id' = 'ZQ1-1'), 'the tree card is gone after ribbons';
  ASSERT zl->>'harvestFrom' IS NOT NULL, 'harvest window shown';
  ASSERT jsonb_array_length(public.bloom_progress(ARRAY[]::text[])) = 0, 'empty scope = nothing';
END $$;
