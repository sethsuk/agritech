-- Managers' problem read models (025): worker_problem_timeliness, problem_case_list, and
-- the problem counts in dashboard_snapshot.

CREATE FUNCTION pg_temp.psubmit(task_type text, form jsonb, secs int, case_id uuid DEFAULT NULL, step text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task_type || '_v1', 'task_type', task_type,
    'worker_id', pg_temp.worker(), 'case_id', case_id, 'step_id', step,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;

DO $$
DECLARE
  c uuid; before public.worker_problem_timeliness; after public.worker_problem_timeliness;
  row public.problem_case_list; snap jsonb; zone_row jsonb; n int;
BEGIN
  SELECT * INTO before FROM public.worker_problem_timeliness WHERE worker_id = pg_temp.worker();

  c := (pg_temp.psubmit('problem_report', '{"problem_type":"root_rot","location":["root"],"severity":"2","photo_spot":"x"}', 10)->>'case_id')::uuid;
  -- Pretend the problem was reported 10 days ago: day-0 and day-7 steps are now overdue.
  UPDATE public.problem_cases SET plan_started_at = now() - interval '10 days', opened_at = now() - interval '10 days' WHERE case_id = c;

  -- Day-0 step done today → late; day-28 step done today → on time.
  PERFORM pg_temp.psubmit('problem_treat', '{"product":"none","photo_mix":"x"}', 20, c, 'root_rot_w1');
  PERFORM pg_temp.psubmit('problem_treat', '{"product":"R20","photo_mix":"x"}', 30, c, 'root_rot_w5');
  -- The whole case is assigned to the worker (036) → each of its overdue to-dos (the day-7
  -- step, checks, follow-ups) counts as assigned & overdue.
  INSERT INTO public.problem_case_assignments (case_id, worker_id, assigned_by)
  VALUES (c, pg_temp.worker(), pg_temp.worker());
  SELECT count(*) INTO n FROM public.case_todos WHERE case_id = c AND overdue;
  ASSERT n >= 1, 'the case has overdue to-dos';

  SELECT * INTO after FROM public.worker_problem_timeliness WHERE worker_id = pg_temp.worker();
  ASSERT after.late = before.late + 1, 'late step counted: ' || after.late || ' vs ' || before.late;
  ASSERT after.on_time = before.on_time + 1, 'on-time step counted';
  ASSERT after.assigned_overdue = before.assigned_overdue + n, 'assigned overdue counted: ' || after.assigned_overdue || ' vs ' || before.assigned_overdue || ' + ' || n;

  SELECT * INTO row FROM public.problem_case_list WHERE case_id = c;
  ASSERT row.overdue_count >= 1 AND row.oldest_overdue < (now() AT TIME ZONE 'Asia/Bangkok')::date, 'list shows overdue';
  ASSERT row.next_due IS NOT NULL, 'list shows the next due date';
  -- Overdue counts visits: several overdue checks are one visit.
  ASSERT (SELECT count(*) FROM public.case_todos WHERE case_id = c AND overdue AND kind = 'check') >= 2, 'setup: 2+ overdue checks';
  ASSERT row.overdue_count = 1 + (SELECT count(*) FROM public.case_todos WHERE case_id = c AND overdue AND kind = 'treat'),
    'overdue checks count once: ' || row.overdue_count;

  snap := public.dashboard_snapshot(3);
  SELECT z INTO zone_row FROM jsonb_array_elements(snap->'problems') z WHERE z->>'zone' = 'Z' AND z->>'side' = 'L';
  ASSERT (zone_row->>'open')::int >= 1 AND (zone_row->>'overdue')::int >= 1, 'snapshot counts the case: ' || COALESCE(zone_row::text, 'none');
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(snap->'overdueProblems') o WHERE o->>'case_id' = c::text), 'snapshot lists the overdue case';

  -- Proposing to close moves it to "ready" in the snapshot.
  PERFORM pg_temp.psubmit('problem_check', '{"outcome":"better","severity":"1","photo_check":"x","ready_to_close":true}', 40, c);
  snap := public.dashboard_snapshot(3);
  SELECT z INTO zone_row FROM jsonb_array_elements(snap->'problems') z WHERE z->>'zone' = 'Z' AND z->>'side' = 'L';
  ASSERT (zone_row->>'ready')::int >= 1, 'snapshot counts ready-to-close';
END $$;
