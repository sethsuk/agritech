-- Read models for the managers' problem screens (PR B). Views only; re-runnable.

-- worker_problem_timeliness — did each worker do plan steps on time? (owner's ask: see
-- whether workers treated when they were supposed to.) Over the last 90 Bangkok days:
--   on_time  a treat/check logged for a plan step on or before the step's due date
--   late     logged after it
-- plus `assigned_overdue`: overdue to-dos of the cases a manager assigned to the worker
-- (problem_case_assignments, 036 — the whole case, not single to-dos).
-- Due dates follow the case's current plan start (an "extend" moves them), and only steps
-- logged since that start count — the same rule as case_todos.
CREATE OR REPLACE VIEW public.worker_problem_timeliness WITH (security_invoker = true) AS
WITH step_logs AS (
  SELECT l.worker_id,
         (l.submitted_at AT TIME ZONE 'Asia/Bangkok')::date AS done_on,
         (c.plan_started_at AT TIME ZONE 'Asia/Bangkok')::date + s.day_offset + s.grace_days AS due_on
  FROM public.problem_case_logs l
  JOIN public.problem_cases c ON c.case_id = l.case_id
  JOIN public.problem_steps s ON s.step_id = l.step_id
  WHERE l.step_id IS NOT NULL
    AND l.submitted_at >= c.plan_started_at
    AND (l.submitted_at AT TIME ZONE 'Asia/Bangkok')::date >= (NOW() AT TIME ZONE 'Asia/Bangkok')::date - 90
)
SELECT
  w.worker_id,
  COALESCE(sl.on_time, 0) AS on_time,
  COALESCE(sl.late, 0) AS late,
  COALESCE(ao.n, 0) AS assigned_overdue
FROM public.workers w
LEFT JOIN (
  SELECT worker_id,
         COUNT(*) FILTER (WHERE done_on <= due_on)::int AS on_time,
         COUNT(*) FILTER (WHERE done_on > due_on)::int AS late
  FROM step_logs GROUP BY worker_id
) sl ON sl.worker_id = w.worker_id
LEFT JOIN (
  SELECT a.worker_id, COUNT(*)::int AS n
  FROM public.problem_case_assignments a
  JOIN public.case_todos t ON t.case_id = a.case_id
  WHERE t.overdue
  GROUP BY a.worker_id
) ao ON ao.worker_id = w.worker_id;

-- problem_case_list — one row per case for the managers' list: the case state plus a
-- to-do summary (how many are overdue, the next due date) and whether anything is assigned.
-- overdue_count counts VISITS needed, like lib/derived/todos.ts actionableTodos: each
-- overdue treatment, plus one for any overdue checks (one visit covers them all).
-- due_now: the last day for work that can be done today already (a first treatment has days
-- allowed, T-107), so screens say "do by …", not "next … on …", which reads as "wait".
CREATE OR REPLACE VIEW public.problem_case_list WITH (security_invoker = true) AS
SELECT
  st.*,
  COALESCE(td.overdue_count, 0) AS overdue_count,
  td.oldest_overdue,
  td.next_due,
  td.due_now
FROM public.problem_case_state st
LEFT JOIN (
  SELECT case_id,
         (COUNT(*) FILTER (WHERE overdue AND kind = 'treat')
          + CASE WHEN bool_or(overdue AND kind = 'check') THEN 1 ELSE 0 END)::int AS overdue_count,
         MIN(due_date) FILTER (WHERE overdue) AS oldest_overdue,
         MIN(due_date) FILTER (WHERE NOT done AND NOT overdue) AS next_due,
         MIN(due_date) FILTER (WHERE NOT done AND due_today) AS due_now
  FROM public.case_todos GROUP BY case_id
) td ON td.case_id = st.case_id;
