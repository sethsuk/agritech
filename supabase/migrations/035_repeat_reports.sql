-- A problem reported again by another worker (farm request, Dec 2026).
--
-- submit_task_log (014) now ADDS a second worker's report of a problem already open on the
-- tree to that case instead of refusing it: the worker can't know someone else reported it,
-- and their photos are useful to the supervisor. The same worker still can't report it again
-- while it's live (problem_already_reported) — a check is how they update it. An added
-- report: is a problem_report log with the case's case_id but NOT its report_log_id; can
-- only raise the case's severity (case_severity_at, 024) and then raises problem_worsening;
-- ticks off no to-do; can always be voided (the case's first report can't, once anything
-- else is logged on it).
--
-- problem_case_reporters — who has reported each case (the first report and added ones),
-- for the worker's picker ("you reported this") and the supervisor's list ("2 workers").
-- A separate view because problem_case_list (025) selects problem_case_state.*, so a new
-- column there would break 025's CREATE OR REPLACE on the next migrate.
-- Re-runnable.

CREATE OR REPLACE VIEW public.problem_case_reporters WITH (security_invoker = true) AS
SELECT
  l.case_id,
  COUNT(*)::int AS report_count,
  array_agg(DISTINCT l.worker_id) AS reporter_ids
FROM public.problem_case_logs l
WHERE l.task_type = 'problem_report'
GROUP BY l.case_id;
