-- Reopen / extend / new diagnosis restart the plan: an old "looks recovered" check from
-- before that must not flip the case straight back to ready_to_close (which hides its
-- to-dos). Logs are stamped in the past so the manager's actions (real clock) come after.

CREATE FUNCTION pg_temp.psubmit(task_type text, form jsonb, secs int, case_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task_type || '_v1', 'task_type', task_type,
    'worker_id', pg_temp.worker(), 'case_id', case_id,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now() + make_interval(secs => secs - 60),
    'qr_scanned_at', now() + make_interval(secs => secs - 60), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;
CREATE FUNCTION pg_temp.manager() RETURNS uuid LANGUAGE sql AS
$$ SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1 $$;
CREATE FUNCTION pg_temp.status(c uuid) RETURNS text LANGUAGE sql AS
$$ SELECT status FROM public.problem_cases WHERE case_id = c $$;

DO $$
DECLARE c uuid; ready jsonb := '{"outcome":"better","severity":"1","photo_check":"x","ready_to_close":true}';
BEGIN
  -- Propose close → close → reopen: the case is open again, with to-dos.
  c := (pg_temp.psubmit('problem_report', '{"problem_type":"thrips","location":["leaf"],"severity":"2","photo_spot":"x"}', -300)->>'case_id')::uuid;
  ASSERT pg_temp.psubmit('problem_check', ready, -200, c)->>'error' IS NULL, 'check';
  ASSERT pg_temp.status(c) = 'ready_to_close', 'ready';
  ASSERT public.manager_case_action(c, pg_temp.manager(), 'close', NULL, NULL, 'https://x/c.jpg')->>'error' IS NULL, 'close';
  ASSERT public.manager_case_action(c, pg_temp.manager(), 'reopen')->>'error' IS NULL, 'reopen';
  ASSERT pg_temp.status(c) = 'open', 'reopened case stays open, got ' || pg_temp.status(c);
  ASSERT EXISTS (SELECT 1 FROM public.case_todos WHERE case_id = c), 'reopened case has to-dos';

  -- Extend while waiting to close: the plan restarts and the case is open again.
  c := (pg_temp.psubmit('problem_report', '{"problem_type":"moles","location":["root"],"severity":"2","photo_spot":"x"}', -150)->>'case_id')::uuid;
  ASSERT pg_temp.psubmit('problem_check', ready, -100, c)->>'error' IS NULL, 'check 2';
  ASSERT pg_temp.status(c) = 'ready_to_close', 'ready 2';
  ASSERT public.manager_case_action(c, pg_temp.manager(), 'extend')->>'error' IS NULL, 'extend';
  ASSERT pg_temp.status(c) = 'open', 'extended case is open, got ' || pg_temp.status(c);
  ASSERT EXISTS (SELECT 1 FROM public.case_todos WHERE case_id = c), 'extended case has to-dos';
END $$;
