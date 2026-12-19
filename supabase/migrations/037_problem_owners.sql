-- Who is behind on the problems they were given (owner, Dec 2026: problems open to anyone
-- were neglected, so every problem should have a worker — a supervisor assigns it or a
-- worker takes it — and supervisors see who has overdue ones). Views only; re-runnable.

-- worker_problem_load — per worker: live problem cases assigned to them (open or waiting
-- to close) and, of those, the open ones with a to-do overdue. Counts problems, like the
-- Problems list's "Overdue" (worker_problem_timeliness.assigned_overdue counts to-dos).
CREATE OR REPLACE VIEW public.worker_problem_load WITH (security_invoker = true) AS
SELECT
  a.worker_id,
  COUNT(*)::int AS assigned_live,
  COUNT(*) FILTER (WHERE l.status = 'open' AND l.overdue_count > 0)::int AS overdue_cases
FROM public.problem_case_assignments a
JOIN public.problem_case_list l ON l.case_id = a.case_id
WHERE l.status IN ('open', 'ready_to_close')
GROUP BY a.worker_id;
