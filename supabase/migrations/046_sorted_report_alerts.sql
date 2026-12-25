-- A "new report" alert has done its job once the report is identified (T-109, farm, Dec 2026:
-- the bell listed 19 reports that had all been dealt with, and none of the overdue work).
-- Sorting a report resolves its alert (042), but two kinds were left open:
--   - reports from before 042, which opened their problem straight away (case_id) and so are
--     never sorted;
--   - alerts reopened by hand after the report was sorted (the API refuses that now).
-- Closes the alerts only — problems, reports and treatment records are untouched. Runs on every
-- db:migrate; finds nothing once they're closed.
CREATE OR REPLACE FUNCTION public.close_identified_report_alerts()
RETURNS INTEGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  n INTEGER;
BEGIN
  UPDATE public.alerts a
  SET status = 'resolved', resolution_action_taken = 'report_sorted', resolution_resolved_at = NOW()
  FROM public.task_logs l
  WHERE l.log_id = a.triggered_by_log_id
    AND a.subtype = 'problem_reported' AND a.status IN ('open', 'reviewed')
    AND (l.case_id IS NOT NULL
         OR EXISTS (SELECT 1 FROM public.problem_report_reviews r WHERE r.report_log_id = l.log_id));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
REVOKE EXECUTE ON FUNCTION public.close_identified_report_alerts() FROM PUBLIC, anon, authenticated;

SELECT public.close_identified_report_alerts();
