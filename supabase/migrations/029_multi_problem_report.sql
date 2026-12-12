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

CREATE OR REPLACE FUNCTION public.submit_problem_report(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_raw     JSONB := p->'form_data'->'problem_type';
  v_types   TEXT[];
  v_sub     TEXT := NULLIF(p->>'submission_id', '');
  v_p       JSONB;
  v_r       JSONB;
  v_first   JSONB;
  v_err     JSONB;
  v_logs    JSONB := '[]'::jsonb;
  v_cases   JSONB := '[]'::jsonb;
  v_merged  JSONB := '[]'::jsonb;
  i         INTEGER;
BEGIN
  IF jsonb_typeof(v_raw) = 'array' THEN
    v_types := ARRAY(SELECT jsonb_array_elements_text(v_raw));
  ELSE
    -- A single string (older clients, restored drafts) — or missing: let submit_task_log
    -- refuse it the usual way.
    RETURN public.submit_task_log(p);
  END IF;
  IF COALESCE(array_length(v_types, 1), 0) = 0 THEN
    RETURN jsonb_build_object('error', 'invalid_problem_type');
  END IF;

  BEGIN
    FOR i IN 1 .. array_length(v_types, 1) LOOP
      v_p := jsonb_set(p, '{form_data,problem_type}', to_jsonb(v_types[i]));
      IF v_sub IS NOT NULL AND i > 1 THEN
        v_p := jsonb_set(v_p, '{submission_id}', to_jsonb(md5(v_sub || ':' || v_types[i])::uuid::text));
      END IF;
      v_r := public.submit_task_log(v_p);
      IF v_r ? 'error' THEN
        v_err := v_r;
        RAISE EXCEPTION USING ERRCODE = 'PR001', MESSAGE = 'problem report refused';
      END IF;
      IF i = 1 THEN v_first := v_r; END IF;
      v_logs := v_logs || to_jsonb(v_r->>'log_id');
      v_cases := v_cases || COALESCE(v_r->'case_id', 'null'::jsonb);
      IF COALESCE((v_r->>'merged')::boolean, FALSE) THEN v_merged := v_merged || to_jsonb(v_types[i]); END IF;
    END LOOP;
  EXCEPTION WHEN SQLSTATE 'PR001' THEN
    -- The block's savepoint undoes the problems already saved.
    RETURN v_err;
  END;

  RETURN v_first || jsonb_build_object('log_ids', v_logs, 'case_ids', v_cases, 'merged_types', v_merged);
END
$$;

REVOKE EXECUTE ON FUNCTION public.submit_problem_report(JSONB) FROM PUBLIC, anon, authenticated;
