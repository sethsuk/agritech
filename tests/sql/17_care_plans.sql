-- Care plans (030): the last pick starts the post-harvest plan; step windows; staff-only
-- steps; the day-120 decision closes the plan and a void reopens it; manual start/cancel.

CREATE FUNCTION pg_temp.role_worker(r text) RETURNS uuid LANGUAGE sql AS $$
  SELECT w.worker_id FROM public.workers w JOIN public.users u ON u.id = w.worker_id
  WHERE u.role::text = r ORDER BY w.created_at LIMIT 1
$$;
CREATE FUNCTION pg_temp.care(who uuid, task_def text, plan uuid, step text, form jsonb, secs int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task_def, 'task_type', replace(task_def, '_v1', ''),
    'worker_id', who, 'plan_id', plan, 'plan_step_id', step,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;
CREATE FUNCTION pg_temp.open_plan() RETURNS public.care_plans LANGUAGE sql AS
$$ SELECT * FROM public.care_plans WHERE tree_id = 'ZQ1-1' AND plan_type_id = 'post_harvest' AND status = 'open' $$;

DO $$
DECLARE
  w uuid := pg_temp.role_worker('worker');
  m uuid := pg_temp.role_worker('manager');
  r jsonb; s uuid; p public.care_plans; t record; appr uuid; st public.care_plan_state;
  task jsonb := '{"photo_work":["https://x/1.jpg"]}';
BEGIN
  ASSERT w IS NOT NULL AND m IS NOT NULL, 'need a worker and a supervisor with workers rows';

  -- Two open sets; harvesting out the first one is not the last pick.
  s := (pg_temp.submit('bloom_log_v1', 'bloom_log', '{"color":"red","flower_count":5}', 1)->>'set_id')::uuid;
  PERFORM pg_temp.submit('bloom_log_v1', 'bloom_log', '{"color":"blue","flower_count":5}', 2);
  PERFORM pg_temp.submit('harvest_log_v1', 'harvest', jsonb_build_object('set_id', s, 'grade_counts', '{"A":5}'::jsonb), 3);
  ASSERT (pg_temp.open_plan()).plan_id IS NULL, 'no plan while a set is still open';

  -- The last pick (final_pick on the other set) starts the plan, Day 0 = the harvest date.
  s := (SELECT set_id FROM public.sets WHERE tree_id = 'ZQ1-1' AND closed_at IS NULL);
  r := pg_temp.submit('harvest_log_v1', 'harvest', jsonb_build_object('set_id', s, 'grade_counts', '{"A":2}'::jsonb, 'final_pick', true), 4);
  p := pg_temp.open_plan();
  ASSERT p.plan_id IS NOT NULL AND p.started_from = 'harvest' AND p.start_log_id = (r->>'log_id')::uuid, 'plan started by the last pick';
  ASSERT p.day0 = ((now() + interval '4 seconds') AT TIME ZONE 'Asia/Bangkok')::date, 'day 0 = harvest date';

  -- Windows: PH-07 runs day 15–30. Move Day 0 back 20 days → PH-07 visible, not overdue;
  -- PH-02 (day 1–3) overdue; PH-15 (day 120) not visible yet.
  UPDATE public.care_plans SET day0 = day0 - 20 WHERE plan_id = p.plan_id;
  SELECT * INTO t FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-07';
  ASSERT t.visible AND NOT t.overdue AND NOT t.done, 'PH-07 in its window';
  ASSERT (SELECT overdue FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-02'), 'PH-02 overdue';
  ASSERT NOT (SELECT visible FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-15'), 'PH-15 not yet visible';

  -- A worker does a regular step; a second log of it is refused; the wrong form is refused.
  r := pg_temp.care(w, 'care_task_v1', p.plan_id, 'PH-02', task, 10);
  ASSERT r->>'error' IS NULL AND (r->>'plan_id')::uuid = p.plan_id, 'worker logs PH-02: ' || r;
  ASSERT (SELECT done FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-02'), 'PH-02 done';
  ASSERT pg_temp.care(w, 'care_task_v1', p.plan_id, 'PH-02', task, 11)->>'error' = 'step_already_done', 'no second PH-02';
  ASSERT pg_temp.care(w, 'care_group_v1', p.plan_id, 'PH-02', '{}', 12)->>'error' = 'invalid_step', 'wrong form refused';
  ASSERT pg_temp.care(w, 'care_task_v1', gen_random_uuid(), 'PH-03', task, 12)->>'error' = 'plan_not_open', 'unknown plan refused';

  -- Staff-only steps: a worker is refused, a supervisor logs it; the group is derived.
  ASSERT pg_temp.care(w, 'care_group_v1', p.plan_id, 'PH-01', '{"health_group":"C"}', 13)->>'error' = 'step_staff_only', 'worker refused PH-01';
  ASSERT pg_temp.care(m, 'care_group_v1', p.plan_id, 'PH-01', '{"health_group":"C"}', 14)->>'error' IS NULL, 'supervisor logs PH-01';
  SELECT * INTO st FROM public.care_plan_state cps WHERE cps.plan_id = p.plan_id;
  ASSERT st.health_group = 'C' AND st.steps_done = 2 AND st.day_n = 20, 'state: group C, 2 done, day 20';
  ASSERT pg_temp.care(w, 'care_task_v1', p.plan_id, 'PH-08', task, 14)->>'error' = 'invalid_step', 'PH-08 needs the pest-check form';

  -- PH-08 repeats (farm, Dec 2026): "still found, sprayed" → due again 7 days after that log;
  -- an early re-check is allowed; "clear" finishes it; a correction back re-opens it.
  r := pg_temp.care(w, 'care_pest_check_v1', p.plan_id, 'PH-08', '{"found":["thrips"],"outcome":"spray_again"}', 15);
  ASSERT r->>'error' IS NULL, 'pest check logged: ' || r;
  SELECT * INTO t FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-08';
  ASSERT NOT t.done AND NOT t.visible AND t.repeat_round = 1
     AND t.start_date = ((now() + interval '15 seconds') AT TIME ZONE 'Asia/Bangkok')::date + 7, 're-check due in 7 days';
  -- Pretend 8 days passed: the re-check is overdue (due day 7).
  UPDATE public.task_logs SET submitted_at = submitted_at - interval '8 days' WHERE log_id = (r->>'log_id')::uuid;
  SELECT * INTO t FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-08';
  ASSERT t.visible AND t.overdue, 're-check overdue after 8 days';
  -- A worker's "gone" waits for a supervisor: not done, not overdue.
  r := pg_temp.care(w, 'care_pest_check_v1', p.plan_id, 'PH-08', '{"found":["none"],"outcome":"clear"}', 16);
  ASSERT r->>'error' IS NULL, 'clear logged: ' || r;
  SELECT * INTO t FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-08';
  ASSERT t.awaiting_confirmation AND NOT t.done AND NOT t.overdue AND t.repeat_round = 2, 'awaiting confirmation';
  ASSERT (SELECT awaiting_count FROM public.care_plan_state WHERE plan_id = p.plan_id) = 1, 'awaiting counted';
  -- Reject ("spray again"): due again today. A new "gone", then confirm: done.
  ASSERT public.manager_care_step_action(p.plan_id, 'PH-08', m, 'reject_clear')->>'error' IS NULL, 'reject';
  SELECT * INTO t FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-08';
  ASSERT NOT t.awaiting_confirmation AND NOT t.done AND t.visible AND t.end_date = (now() AT TIME ZONE 'Asia/Bangkok')::date, 'due again today';
  ASSERT public.manager_care_step_action(p.plan_id, 'PH-08', m, 'confirm_clear')->>'error' = 'step_not_awaiting', 'nothing to confirm';
  r := pg_temp.care(w, 'care_pest_check_v1', p.plan_id, 'PH-08', '{"found":["none"],"outcome":"clear"}', 17);
  ASSERT public.manager_care_step_action(p.plan_id, 'PH-08', m, 'confirm_clear')->>'error' IS NULL, 'confirm';
  ASSERT (SELECT done AND NOT awaiting_confirmation FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-08'), 'PH-08 done';
  ASSERT pg_temp.care(w, 'care_pest_check_v1', p.plan_id, 'PH-08', '{"found":["none"],"outcome":"clear"}', 18)->>'error' = 'step_already_done', 'no log after confirmed clear';
  ASSERT pg_temp.correct((r->>'log_id')::uuid, '{"found":["thrips"],"outcome":"spray_again"}')->>'error' IS NULL, 'correct to spray again';
  ASSERT NOT (SELECT done FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-08'), 'correction re-opens PH-08';

  -- Day 120 (move Day 0 back so PH-15's window has started): "not yet" keeps the plan open
  -- and the step to do; "approved" closes it.
  UPDATE public.care_plans SET day0 = day0 - 100 WHERE plan_id = p.plan_id;
  ASSERT pg_temp.care(m, 'care_approval_v1', p.plan_id, 'PH-15', '{"decision":"not_ready"}', 20)->>'error' IS NULL, 'not ready';
  ASSERT (pg_temp.open_plan()).plan_id = p.plan_id, 'still open after not-ready';
  ASSERT NOT (SELECT done FROM public.care_todos WHERE plan_id = p.plan_id AND step_id = 'PH-15'), 'PH-15 still to do';
  appr := (pg_temp.care(m, 'care_approval_v1', p.plan_id, 'PH-15', '{"decision":"approved"}', 30)->>'log_id')::uuid;
  ASSERT (SELECT status = 'closed' AND outcome = 'approved' FROM public.care_plans WHERE plan_id = p.plan_id), 'approved closes';
  ASSERT pg_temp.care(w, 'care_task_v1', p.plan_id, 'PH-03', task, 31)->>'error' = 'plan_not_open', 'closed plan refuses logs';

  -- Voiding the approval reopens the plan; correcting it back to approved closes it again.
  ASSERT public.void_task_log(appr, m, TRUE, 'sql test')->>'error' IS NULL, 'void approval';
  ASSERT (SELECT status FROM public.care_plans WHERE plan_id = p.plan_id) = 'open', 'reopened by void';

  -- A supervisor starts a plan for the tree again (replace): the open one is superseded.
  r := public.manager_start_care_plan(m, 'post_harvest', (now() AT TIME ZONE 'Asia/Bangkok')::date, 'ZQ1-1', NULL, NULL, FALSE);
  ASSERT (r->>'skipped')::int = 1 AND (r->>'started')::int = 0, 'existing open plan skipped: ' || r;
  r := public.manager_start_care_plan(m, 'post_harvest', (now() AT TIME ZONE 'Asia/Bangkok')::date, 'ZQ1-1', NULL, NULL, TRUE);
  ASSERT (r->>'started')::int = 1, 'replaced: ' || r;
  ASSERT (SELECT outcome FROM public.care_plans WHERE plan_id = p.plan_id) = 'superseded', 'old plan superseded';
  ASSERT (pg_temp.open_plan()).started_from = 'manager', 'new manual plan open';
  ASSERT public.manager_start_care_plan(m, 'post_harvest', ((now() AT TIME ZONE 'Asia/Bangkok')::date + 1), 'ZQ1-1')->>'error' = 'invalid_day0', 'future day 0 refused';

  -- Cancel.
  ASSERT public.manager_cancel_care_plan((pg_temp.open_plan()).plan_id, m)->>'error' IS NULL, 'cancel';
  ASSERT (pg_temp.open_plan()).plan_id IS NULL, 'no open plan after cancel';
END $$;
