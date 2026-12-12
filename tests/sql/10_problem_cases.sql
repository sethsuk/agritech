-- Problem cases (024): report → treat/check → ready to close → manager close; to-dos;
-- alerts; corrections and voids re-sync the case. Runs on the prelude's tree ZQ1-1.

CREATE FUNCTION pg_temp.psubmit(task_type text, form jsonb, secs int, case_id uuid DEFAULT NULL, step text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task_type || '_v1', 'task_type', task_type,
    'worker_id', pg_temp.worker(), 'case_id', case_id, 'step_id', step,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;
CREATE FUNCTION pg_temp.manager() RETURNS uuid LANGUAGE sql AS
$$ SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1 $$;
CREATE FUNCTION pg_temp.status(c uuid) RETURNS text LANGUAGE sql AS
$$ SELECT status FROM public.problem_cases WHERE case_id = c $$;
CREATE FUNCTION pg_temp.alert_tier(subtype text) RETURNS text LANGUAGE sql AS
$$ SELECT tier::text FROM public.alerts WHERE tree_id = 'ZQ1-1' AND alerts.subtype = alert_tier.subtype AND status IN ('open','reviewed') LIMIT 1 $$;

DO $$
DECLARE
  r jsonb; rep jsonb; c uuid; chk jsonb; t record;
  today date := (now() AT TIME ZONE 'Asia/Bangkok')::date;
  report_form jsonb := '{"problem_type":"root_rot","location":["root"],"severity":"2","photo_spot":"x"}';
BEGIN
  -- Report: opens a case whose plan starts now; the report carries the case.
  rep := pg_temp.psubmit('problem_report', report_form, 10);
  ASSERT rep->>'error' IS NULL, 'report failed: ' || rep;
  c := (rep->>'case_id')::uuid;
  ASSERT pg_temp.status(c) = 'open', 'new case is open';
  ASSERT (SELECT report_log_id FROM public.problem_cases WHERE case_id = c) = (rep->>'log_id')::uuid, 'report_log_id set';
  ASSERT (SELECT case_id FROM public.task_logs WHERE log_id = (rep->>'log_id')::uuid) = c, 'report log carries case_id';
  ASSERT pg_temp.alert_tier('problem_reported') = 'tier_2', 'severity 2 → tier 2 alert';

  -- One live case per problem per tree; unknown problems refused.
  ASSERT pg_temp.psubmit('problem_report', report_form, 20)->>'error' = 'problem_already_reported', 'the same worker can''t report it twice (035)';
  ASSERT pg_temp.psubmit('problem_report', '{"problem_type":"nope","severity":"1"}', 20)->>'error' = 'invalid_problem_type', 'bad type refused';

  -- Treatments / checks need a live case on this tree and a step of the right problem + kind.
  ASSERT pg_temp.psubmit('problem_treat', '{"product":"none"}', 30)->>'error' = 'case_not_open', 'no case refused';
  ASSERT pg_temp.psubmit('problem_treat', '{"product":"none"}', 30, c, 'root_rot_w3')->>'error' = 'invalid_step', 'check step as treat refused';
  ASSERT pg_temp.psubmit('problem_treat', '{"product":"none"}', 30, c, 'thrips_d0')->>'error' = 'invalid_step', 'other problem step refused';

  -- To-dos: due = plan start + offset; the day-0 treatment is due today, not done.
  SELECT * INTO t FROM public.case_todos WHERE case_id = c AND step_id = 'root_rot_w2';
  ASSERT t.due_date = (((now() + interval '10 seconds') AT TIME ZONE 'Asia/Bangkok')::date + 7), 'w2 due on day 7';
  SELECT * INTO t FROM public.case_todos WHERE case_id = c AND step_id = 'root_rot_w1';
  ASSERT NOT t.done AND t.kind = 'treat', 'w1 open';
  -- Severity 2 adds a rolling follow-up check due 3 days after the report.
  SELECT * INTO t FROM public.case_todos WHERE case_id = c AND step_id IS NULL;
  ASSERT t.kind = 'check' AND t.due_date = today + 3, 'severity-2 follow-up due in 3 days: ' || t.due_date;

  r := pg_temp.psubmit('problem_treat', '{"product":"R46","amount":40,"unit":"g","photo_mix":"x"}', 40, c, 'root_rot_w1');
  ASSERT r->>'error' IS NULL, 'treat failed: ' || r;
  ASSERT (SELECT done FROM public.case_todos WHERE case_id = c AND step_id = 'root_rot_w1'), 'w1 done after its treatment';
  ASSERT (SELECT treat_count FROM public.problem_case_state WHERE case_id = c) = 1, 'treat counted';

  -- A worse check raises problem_worsening; severity 3 makes the follow-up daily.
  r := pg_temp.psubmit('problem_check', '{"outcome":"worse","severity":"3","photo_check":"x"}', 50, c);
  ASSERT pg_temp.alert_tier('problem_worsening') = 'tier_2', 'worsening alert';
  ASSERT (SELECT severity FROM public.problem_case_state WHERE case_id = c) = 3, 'severity follows the latest check';
  ASSERT (SELECT due_date FROM public.case_todos WHERE case_id = c AND step_id IS NULL) = today + 1, 'severity-3 follow-up daily';

  -- Proposing to close: status ready_to_close, an alert, and no to-dos while waiting.
  chk := pg_temp.psubmit('problem_check', '{"outcome":"better","severity":"1","photo_check":"x","ready_to_close":true}', 60, c);
  ASSERT pg_temp.status(c) = 'ready_to_close', 'ready to close';
  ASSERT pg_temp.alert_tier('problem_ready_to_close') = 'tier_2', 'ready-to-close alert';
  ASSERT NOT EXISTS (SELECT 1 FROM public.case_todos WHERE case_id = c), 'no to-dos while waiting';

  -- Voiding that check reopens the case and clears its alert.
  ASSERT pg_temp.void((chk->>'log_id')::uuid)->>'error' IS NULL, 'void check';
  ASSERT pg_temp.status(c) = 'open', 'void reopens';
  ASSERT pg_temp.alert_tier('problem_ready_to_close') IS NULL, 'ready alert dismissed';

  -- Correcting the report's severity re-tiers its alert; its problem is locked.
  ASSERT pg_temp.correct((rep->>'log_id')::uuid, report_form || '{"severity":"4"}')->>'error' IS NULL, 'correct report';
  ASSERT pg_temp.alert_tier('problem_reported') = 'tier_1', 'severity 4 → tier 1';
  ASSERT pg_temp.correct((rep->>'log_id')::uuid, report_form || '{"problem_type":"thrips"}')->>'error' = 'locked_field', 'problem locked';

  -- A report with treatments/checks can't be voided.
  ASSERT pg_temp.void((rep->>'log_id')::uuid)->>'error' = 'case_has_activity', 'report void blocked';

  -- Manager: diagnosis restarts the plan; close needs a photo and resolves problem alerts.
  ASSERT public.manager_case_action(c, pg_temp.manager(), 'set_problem_type', NULL, 'base_rot')->>'error' IS NULL, 'diagnose';
  ASSERT EXISTS (SELECT 1 FROM public.case_todos WHERE case_id = c AND step_id = 'base_rot_w1' AND NOT done), 'new plan to-dos';
  ASSERT public.manager_case_action(c, pg_temp.manager(), 'set_severity', 2)->>'error' IS NULL, 'set severity';
  -- The test's logs are stamped now()+N s (now() is frozen in a transaction) while actions use
  -- the real clock; place the manager's action after them, as it would be in real time.
  UPDATE public.problem_case_actions SET at = now() + interval '1000 seconds' WHERE case_id = c AND action = 'set_severity';
  ASSERT (SELECT severity FROM public.problem_case_state WHERE case_id = c) = 2, 'manager severity wins (latest)';
  ASSERT public.manager_case_action(c, pg_temp.manager(), 'close')->>'error' = 'close_photo_required', 'close needs photo';
  ASSERT public.manager_case_action(c, pg_temp.manager(), 'close', NULL, NULL, 'https://x/close.jpg', 'healed')->>'error' IS NULL, 'close';
  ASSERT pg_temp.status(c) = 'closed', 'closed';
  ASSERT pg_temp.alert_tier('problem_reported') IS NULL AND pg_temp.alert_tier('problem_worsening') IS NULL, 'problem alerts resolved';
  ASSERT pg_temp.psubmit('problem_check', '{"outcome":"same","severity":"1","photo_check":"x"}', 70, c)->>'error' = 'case_not_open', 'closed case refuses logs';
  ASSERT public.manager_case_action(c, pg_temp.manager(), 'reopen')->>'error' IS NULL AND pg_temp.status(c) = 'open', 'reopen';
  ASSERT (SELECT count(*) FROM public.problem_case_actions WHERE case_id = c) = 4, 'audit trail';

  -- A report voided before any other work voids its case; the problem can be reported again.
  r := pg_temp.psubmit('problem_report', '{"problem_type":"thrips","location":["leaf"],"severity":"1","photo_spot":"x"}', 80);
  ASSERT pg_temp.void((r->>'log_id')::uuid)->>'error' IS NULL, 'void lone report';
  ASSERT pg_temp.status((r->>'case_id')::uuid) = 'voided', 'case voided';
  ASSERT pg_temp.psubmit('problem_report', '{"problem_type":"thrips","location":["leaf"],"severity":"1","photo_spot":"x"}', 90)->>'error' IS NULL, 're-report after void';

  -- Retry of the same submission returns the original, with its case.
  r := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report', 'worker_id', pg_temp.worker(),
    'submission_id', '00000000-0000-0000-0000-0000000000aa', 'submitted_at', now() + interval '100 seconds',
    'form_opened_at', now(), 'qr_scanned_at', now(), 'qr_value', 'x', 'validation_status', 'passed',
    'validation_flags', '[]'::jsonb, 'form_data', '{"problem_type":"moles","location":["root"],"severity":"1","photo_spot":"x"}'::jsonb));
  chk := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report', 'worker_id', pg_temp.worker(),
    'submission_id', '00000000-0000-0000-0000-0000000000aa', 'submitted_at', now() + interval '110 seconds',
    'form_opened_at', now(), 'qr_scanned_at', now(), 'qr_value', 'x', 'validation_status', 'passed',
    'validation_flags', '[]'::jsonb, 'form_data', '{"problem_type":"moles","location":["root"],"severity":"1","photo_spot":"x"}'::jsonb));
  ASSERT (chk->>'duplicate')::boolean AND chk->>'case_id' = r->>'case_id', 'idempotent retry returns the case: ' || r::text || ' vs ' || chk::text;
END $$;

-- Zone watering: one row per zone side per day.
DO $$
BEGIN
  INSERT INTO public.zone_routine_logs (zone, side, routine, day, worker_id, duration_minutes)
  VALUES ('Z', 'L', 'watering', (now() AT TIME ZONE 'Asia/Bangkok')::date, pg_temp.worker(), 30);
  ASSERT (SELECT done FROM public.zone_todos WHERE zone = 'Z' AND side = 'L'), 'zone watering done';
  BEGIN
    INSERT INTO public.zone_routine_logs (zone, side, routine, day, worker_id)
    VALUES ('Z', 'L', 'watering', (now() AT TIME ZONE 'Asia/Bangkok')::date, pg_temp.worker());
    ASSERT FALSE, 'second watering log for the same day should fail';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;

-- The rollups stayed exact through all of the above.
DO $$
DECLARE before jsonb; after jsonb;
BEGIN
  SELECT jsonb_agg(to_jsonb(d) ORDER BY day, zone, side, task_type, worker_id, validation_status) INTO before
  FROM public.daily_log_counts d WHERE n <> 0;
  PERFORM public.rollup_rebuild();
  SELECT jsonb_agg(to_jsonb(d) ORDER BY day, zone, side, task_type, worker_id, validation_status) INTO after
  FROM public.daily_log_counts d WHERE n <> 0;
  ASSERT before = after, 'rollups drifted from a rebuild';
END $$;
