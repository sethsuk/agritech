-- 036: the old per-to-do assignments of a case become one whole-case assignment.
-- The two statements below are 036_case_assignments.sql's — keep them in step.
DO $$
DECLARE
  w1 uuid; w2 uuid; c1 uuid; c2 uuid; c3 uuid; got uuid;
BEGIN
  w1 := pg_temp.worker();
  SELECT worker_id INTO w2 FROM public.workers WHERE worker_id <> w1 AND active ORDER BY created_at LIMIT 1;
  ASSERT w2 IS NOT NULL, 'needs two workers';
  c1 := (pg_temp.submit('problem_report_v1', 'problem_report', '{"problem_type":"thrips","location":["leaf"],"severity":"2","photo_spot":"x"}', 10)->>'case_id')::uuid;
  c2 := (pg_temp.submit('problem_report_v1', 'problem_report', '{"problem_type":"root_rot","location":["root"],"severity":"2","photo_spot":"x"}', 20)->>'case_id')::uuid;
  c3 := (pg_temp.submit('problem_report_v1', 'problem_report', '{"problem_type":"leaf_spot","location":["leaf"],"severity":"2","photo_spot":"x"}', 30)->>'case_id')::uuid;

  -- c1: two to-dos, one worker → assigned to them. c2: two workers → left for the supervisor.
  -- c3: already assigned to w2 since (a supervisor's later choice) → kept.
  INSERT INTO public.todo_assignments (todo_key, worker_id, assigned_by) VALUES
    ('case:' || c1 || ':a', w1, w1), ('case:' || c1 || ':b', w1, w1),
    ('case:' || c2 || ':a', w1, w1), ('case:' || c2 || ':b', w2, w1),
    ('case:' || c3 || ':a', w1, w1),
    ('zone:Z:L:watering:2026-12-19', w1, w1);
  INSERT INTO public.problem_case_assignments (case_id, worker_id, assigned_by) VALUES (c3, w2, w1);

  INSERT INTO public.problem_case_assignments (case_id, worker_id, assigned_by, assigned_at)
  SELECT c.case_id, (array_agg(a.worker_id))[1], (array_agg(a.assigned_by ORDER BY a.assigned_at DESC))[1], MAX(a.assigned_at)
  FROM public.todo_assignments a
  JOIN public.problem_cases c ON c.case_id::text = split_part(a.todo_key, ':', 2)
  JOIN public.workers w ON w.worker_id = a.worker_id
  WHERE a.todo_key LIKE 'case:%'
  GROUP BY c.case_id
  HAVING COUNT(DISTINCT a.worker_id) = 1
  ON CONFLICT (case_id) DO NOTHING;
  DELETE FROM public.todo_assignments WHERE todo_key LIKE 'case:%';

  SELECT worker_id INTO got FROM public.problem_case_assignments WHERE case_id = c1;
  ASSERT got = w1, 'one worker''s to-dos → the case is theirs';
  ASSERT NOT EXISTS (SELECT 1 FROM public.problem_case_assignments WHERE case_id = c2), 'split between workers → unassigned';
  SELECT worker_id INTO got FROM public.problem_case_assignments WHERE case_id = c3;
  ASSERT got = w2, 'an existing case assignment is kept';
  ASSERT NOT EXISTS (SELECT 1 FROM public.todo_assignments WHERE todo_key LIKE 'case:%'), 'old per-to-do rows removed';
  ASSERT EXISTS (SELECT 1 FROM public.todo_assignments WHERE todo_key = 'zone:Z:L:watering:2026-12-19'), 'watering assignments stay';

  -- The worker's overdue count follows the whole case (025 worker_problem_timeliness).
  ASSERT (SELECT assigned_overdue FROM public.worker_problem_timeliness WHERE worker_id = w1)
       >= (SELECT count(*) FROM public.case_todos WHERE case_id = c1 AND overdue), 'assigned_overdue reads case assignments';
END $$;
