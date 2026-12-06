-- A manager opens a case without a report (026): it stays open (not "voided" for lacking a
-- report), its severity comes from the open action, its plan's to-dos appear, no alert.
DO $$
DECLARE r jsonb; c uuid; mgr uuid := (SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1);
BEGIN
  r := public.manager_open_case('ZQ1-1', 'stunting', 2, mgr, 'survey');
  ASSERT r->>'error' IS NULL, 'open failed: ' || r::text;
  c := (r->>'case_id')::uuid;
  PERFORM public.sync_case(c);
  ASSERT (SELECT status FROM public.problem_cases WHERE case_id = c) = 'open', 'stays open without a report';
  ASSERT (SELECT severity FROM public.problem_case_state WHERE case_id = c) = 2, 'severity from the open action';
  ASSERT EXISTS (SELECT 1 FROM public.case_todos WHERE case_id = c AND step_id = 'stunting_w1'), 'plan to-dos';
  ASSERT NOT EXISTS (SELECT 1 FROM public.alerts WHERE tree_id = 'ZQ1-1'), 'no alert';
  ASSERT public.manager_open_case('ZQ1-1', 'stunting', 1, mgr)->>'error' = 'problem_already_open', 'one live case per problem';
  ASSERT public.manager_open_case('ZQ1-1', 'nope', 1, mgr)->>'error' = 'invalid_problem_type', 'bad type';
  ASSERT public.manager_open_case('NOPE-1', 'stunting', 1, mgr)->>'error' = 'tree_not_found', 'bad tree';
  -- Workers can treat and close it like any other case.
  r := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_check_v1', 'task_type', 'problem_check', 'worker_id', pg_temp.worker(),
    'case_id', c, 'submitted_at', now() + interval '5 seconds', 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'x', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"outcome":"better","severity":"1","photo_check":"x","ready_to_close":true}'::jsonb));
  ASSERT (SELECT status FROM public.problem_cases WHERE case_id = c) = 'ready_to_close', 'check proposes closing';
END $$;
