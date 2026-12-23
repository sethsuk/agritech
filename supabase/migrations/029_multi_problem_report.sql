-- One report, several problems (farm request, Dec 2026: "เลือกปัญหามากกว่า 1 อย่างไม่ได้").
--
-- The report form's problem_picker may now hold a list. Each problem is still its own
-- report log and its own case — so correcting, voiding, alerts, to-dos and rollups keep
-- working per problem exactly as before. This wrapper splits the submission and runs
-- submit_task_log once per problem, all in ONE transaction: if any problem is refused
-- (e.g. problem_already_open), nothing is saved and that error is returned.
--
-- Idempotency: the first problem keeps the token's submission_id; each further problem
-- gets a deterministic id derived from it, so a retry returns the same logs (duplicate).
--
-- Returns the first problem's result plus `log_ids` / `case_ids` for all of them, and
-- `merged_types`: the problems that were added to a case already open on the tree (035).
-- Re-runnable (CREATE OR REPLACE).

-- 042: reports no longer name problems (the supervisor sorts them), so this is now a plain
-- pass-through kept for old clients: one report log, whatever problem_type held.
CREATE OR REPLACE FUNCTION public.submit_problem_report(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_r JSONB;
BEGIN
  v_r := public.submit_task_log(p);
  IF v_r ? 'error' THEN
    RETURN v_r;
  END IF;
  RETURN v_r || jsonb_build_object('log_ids', jsonb_build_array(v_r->>'log_id'), 'case_ids', '[]'::jsonb,
                                   'merged_types', '[]'::jsonb);
END
$$;

REVOKE EXECUTE ON FUNCTION public.submit_problem_report(JSONB) FROM PUBLIC, anon, authenticated;
