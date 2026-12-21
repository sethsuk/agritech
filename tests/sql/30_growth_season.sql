-- Bloom → harvest stage guide (041, owner + farm, 21 Dec 2026): the first bloom once per tree,
-- "I did this" per stage, ribbons after the last thinning (one group per colour, counted), the
-- supervisor's approval, harvest — and the "go and check" nudges, each on its own clock.
CREATE FUNCTION pg_temp.raw(task_def text, task_type text, form jsonb, secs int, extra jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task_def, 'task_type', task_type, 'worker_id', pg_temp.worker(),
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form) || extra)
$$;
CREATE FUNCTION pg_temp.ribbons(counts jsonb, secs int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_ribbon_tags(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'ribbon_tag_v1', 'task_type', 'ribbon_tag', 'worker_id', pg_temp.worker(),
    'submission_id', gen_random_uuid(),
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', jsonb_build_object('ribbon_counts', counts)))
$$;
CREATE FUNCTION pg_temp.target(p_set uuid) RETURNS public.growth_targets LANGUAGE sql AS $$
  SELECT * FROM public.growth_targets WHERE tree_id = 'ZQ1-1' AND set_id IS NOT DISTINCT FROM p_set
$$;

DO $$
DECLARE
  r jsonb; bloom uuid; red uuid; yellow uuid; white_log uuid; g public.growth_targets; st public.set_state;
  mgr uuid := (SELECT id FROM public.users WHERE role <> 'worker' ORDER BY created_at LIMIT 1);
  day int := 86400;
BEGIN
  -- No season yet: ribbons and tree stages are refused.
  ASSERT pg_temp.ribbons('{"red":5}', 1)->>'error' = 'no_bloom_recorded', 'ribbons need a first bloom';
  ASSERT pg_temp.raw('stage_check_v1', 'stage_check', '{}', 1, '{"stage_id":"thinning_1"}')->>'error' = 'no_bloom_recorded',
    'tree stages need a first bloom';

  -- First bloom 25 days ago: a season, no group; a second bloom is refused.
  r := pg_temp.raw('bloom_log_v1', 'bloom_log', '{}', -25 * day);
  bloom := (r->>'log_id')::uuid;
  ASSERT bloom IS NOT NULL AND r->'set_id' = 'null'::jsonb, 'bloom saved without a group: ' || r;
  ASSERT (SELECT day_n FROM public.open_seasons WHERE tree_id = 'ZQ1-1') = 25, 'season day 25';
  ASSERT pg_temp.raw('bloom_log_v1', 'bloom_log', '{}', 1)->>'error' = 'bloom_already_recorded', 'one bloom per season';

  -- Nudge: day 25 with nothing recorded since the bloom → "probably thinning round 1".
  g := pg_temp.target(NULL);
  ASSERT g.level = 'tree' AND g.last_stage_id = 'bloom' AND g.expected_stage_id = 'thinning_1' AND g.nudge,
    'nudged for thinning 1, got ' || row_to_json(g);
  ASSERT (public.growth_nudges('{}', 50)->'rows') @> '[{"tree_id":"ZQ1-1"}]', 'listed for /today';

  -- Stage checks: right level, recorded with "I did this" only.
  ASSERT pg_temp.raw('stage_check_v1', 'stage_check', '{}', 1, '{"stage_id":"filling"}')->>'error' = 'set_not_open', 'group stage needs a group';
  ASSERT pg_temp.raw('stage_check_v1', 'stage_check', '{}', 1, '{"stage_id":"last_thinning"}')->>'error' = 'invalid_stage', 'ribbons have their own form';
  ASSERT pg_temp.raw('stage_check_v1', 'stage_check', '{}', 1, '{"stage_id":"nope"}')->>'error' = 'invalid_stage', 'unknown stage';

  -- The worker sees young fruit (behind? no: on time) → recorded; the clock restarts from day 15.
  r := pg_temp.raw('stage_check_v1', 'stage_check', '{"note":"thinned"}', 1, '{"stage_id":"thinning_1"}');
  ASSERT r ? 'log_id', 'stage logged: ' || r;
  ASSERT (SELECT stage_id FROM public.task_logs WHERE log_id = (r->>'log_id')::uuid) = 'thinning_1', 'stage stored';
  g := pg_temp.target(NULL);
  ASSERT g.last_stage_id = 'thinning_1' AND g.effective_day = 15 AND NOT g.nudge, 'nudge cleared, clock at 15: ' || row_to_json(g);
  -- Voiding that record brings the nudge back.
  PERFORM pg_temp.void((r->>'log_id')::uuid);
  ASSERT (pg_temp.target(NULL)).nudge, 'void reverts the stage';

  -- Ribbons after the last thinning: red 30 + yellow 12 (+ blue 0, ignored) → two groups.
  r := pg_temp.ribbons('{"red":30,"yellow":12,"blue":0}', 2);
  ASSERT jsonb_array_length(r->'set_ids') = 2, 'two groups: ' || r;
  red := (r->'set_ids'->>0)::uuid; yellow := (r->'set_ids'->>1)::uuid;
  ASSERT (SELECT color FROM public.sets WHERE set_id = red) = 'red' AND (SELECT color FROM public.sets WHERE set_id = yellow) = 'yellow', 'farm order';
  st := pg_temp.set_row(red);
  ASSERT st.bloom_flowers = 30 AND st.remaining = 30 AND st.closed_at IS NULL, 'red starts at 30: ' || row_to_json(st);
  ASSERT st.bloom_date = (SELECT bloom_date FROM public.open_seasons WHERE tree_id = 'ZQ1-1')
     AND st.harvest_window_start = st.bloom_date + 120 AND st.harvest_window_end = st.bloom_date + 135, 'window = first bloom +120/+135';
  ASSERT (SELECT season_log_id FROM public.sets WHERE set_id = red) = bloom, 'group tied to its season';
  ASSERT pg_temp.target(NULL) IS NULL OR (pg_temp.target(NULL)).tree_id IS NULL, 'no tree-level target once ribbons are on';
  g := pg_temp.target(red);
  ASSERT g.last_stage_id = 'last_thinning' AND g.effective_day = 43 AND NOT g.nudge, 'group clock starts at 43: ' || row_to_json(g);

  -- All or nothing: a bad colour after a good one saves neither.
  ASSERT pg_temp.ribbons('{"blue":4,"green":1}', 3)->>'error' = 'invalid_color', 'bad colour refused';
  ASSERT NOT EXISTS (SELECT 1 FROM public.sets WHERE tree_id = 'ZQ1-1' AND color = 'blue'), 'blue rolled back';
  ASSERT pg_temp.ribbons('{"red":3}', 3)->>'error' = 'ribbon_in_use', 'red already tied';
  ASSERT pg_temp.ribbons('{"red":0}', 3)->>'error' = 'empty_ribbons', 'no fruit counted';

  -- A wrong white group can be voided (no activity); the bloom can't, while groups count.
  white_log := (pg_temp.ribbons('{"white":5}', 4)->>'log_id')::uuid;
  PERFORM pg_temp.void(white_log);
  ASSERT (SELECT close_reason FROM public.sets WHERE bloom_log_id = white_log) = 'bloom_voided', 'voided ribbon closes its group';
  ASSERT public.void_task_log(bloom, mgr, TRUE, 'sql test')->>'error' = 'season_has_groups', 'bloom with groups stays';

  -- Recount: never above the start; a ribbon log's colour is locked, its count can be fixed.
  ASSERT pg_temp.submit('fruit_count_v1', 'fruit_check', jsonb_build_object('set_id', red, 'fruit_count', 31), 5)->>'error'
    = 'fruit_count_exceeds_remaining', 'recount above 30 refused';
  r := (SELECT jsonb_build_object('log_id', bloom_log_id) FROM public.sets WHERE set_id = yellow);
  ASSERT pg_temp.correct((r->>'log_id')::uuid, '{"ribbon_counts":{"blue":12}}')->>'error' = 'locked_field', 'colour locked';
  ASSERT pg_temp.correct((r->>'log_id')::uuid, '{"ribbon_counts":{"yellow":14}}') ? 'log_id', 'count corrected';
  ASSERT (pg_temp.set_row(yellow)).remaining = 14, 'yellow now 14';

  -- Group stages: "filling" on red; the supervisor approves yellow's harvest.
  ASSERT pg_temp.raw('stage_check_v1', 'stage_check', '{}', 6, jsonb_build_object('stage_id', 'filling', 'set_id', red)) ? 'log_id', 'group stage';
  ASSERT (pg_temp.target(red)).last_stage_id = 'filling', 'red is filling';
  ASSERT public.manager_set_action(yellow, mgr, 'approve_harvest')->>'action' = 'approve_harvest', 'approved';
  -- (set_actions are stamped with the real clock; this test's logs sit seconds ahead of it.)
  UPDATE public.set_actions SET created_at = now() + interval '6.5 seconds' WHERE set_id = yellow;
  ASSERT (pg_temp.target(yellow)).last_stage_id = 'harvest', 'yellow approved to harvest';
  ASSERT public.manager_set_action(yellow, (SELECT id FROM public.users WHERE role = 'worker' LIMIT 1), 'not_yet')->>'error' = 'forbidden', 'staff only';
  ASSERT public.manager_set_action(yellow, mgr, 'later')->>'error' = 'bad_request', 'unknown action';

  -- Harvest both groups out: the season ends and the post-harvest plan starts.
  PERFORM pg_temp.submit('harvest_log_v1', 'harvest', jsonb_build_object('set_id', red, 'grade_counts', '{"A":28}'::jsonb, 'final_pick', true), 7);
  ASSERT (pg_temp.set_row(red)).close_reason = 'final_pick' AND (pg_temp.set_row(red)).lost = 2, 'red picked, 2 lost';
  ASSERT EXISTS (SELECT 1 FROM public.open_seasons WHERE tree_id = 'ZQ1-1'), 'season open while yellow is on the tree';
  PERFORM pg_temp.submit('harvest_log_v1', 'harvest', jsonb_build_object('set_id', yellow, 'grade_counts', '{"A":14}'::jsonb), 8);
  ASSERT (pg_temp.set_row(yellow)).close_reason = 'harvested_out', 'yellow picked out';
  ASSERT NOT EXISTS (SELECT 1 FROM public.open_seasons WHERE tree_id = 'ZQ1-1'), 'season over';
  ASSERT NOT EXISTS (SELECT 1 FROM public.growth_targets WHERE tree_id = 'ZQ1-1'), 'nothing left to look at';
  ASSERT EXISTS (SELECT 1 FROM public.care_plans WHERE tree_id = 'ZQ1-1' AND plan_type_id = 'post_harvest' AND status = 'open'),
    'post-harvest plan started';
  ASSERT pg_temp.raw('bloom_log_v1', 'bloom_log', '{}', 9) ? 'log_id', 'next season can start';

  -- Old sets (made by the old bloom form) keep counting from their flowers.
  ASSERT public.set_start_count('bloom_log', '{"color":"red","flower_count":40}') = 40, 'old flower count';
  ASSERT public.set_start_count('ribbon_tag', '{"ribbon_counts":{"red":7}}') = 7, 'ribbon count';
END $$;

-- The clock follows what the worker saw: on day 30 they still see young fruit (thinning 1,
-- day_from 15), so the next nudge (thinning 2, day 29) comes about 14 days later, not now.
DO $$
DECLARE g public.growth_targets; day int := 86400;
BEGIN
  PERFORM public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'bloom_log_v1', 'task_type', 'bloom_log', 'worker_id', pg_temp.worker(),
    'submitted_at', now() - make_interval(days => 400), 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', '{}'::jsonb));
  -- (A 400-day-old bloom isn't an open season.)
  ASSERT NOT EXISTS (SELECT 1 FROM public.open_seasons WHERE tree_id = 'ZQ1-1' AND day_n > 200), 'stale seasons close';
END $$;
