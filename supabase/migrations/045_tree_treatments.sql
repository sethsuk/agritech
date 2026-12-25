-- One form for all of a tree's due treatments (T-106, farm usage Dec 2026). Zone D had 53
-- untreated problems on 19 trees: one form per problem meant filling in the same people and
-- photo three or four times at each tree. The form ticks what was done, names the product for
-- each, and asks for the people, photo and note once.
--
-- submit_tree_treatments — p is a submit_task_log payload (tree, recorder, times, GPS…) plus
--   treatments: [{ case_id, step_id, form_data, validation_status, validation_flags }]
-- It writes one ordinary problem_treat log per treatment through submit_task_log, so each case's
-- history, to-dos, job counts, corrections and voids work exactly as for the one-problem form.
-- All or nothing: one refused treatment saves none ({error, case_id, step_id}). A step someone
-- else has treated since the form was opened is refused (step_already_done) rather than recorded
-- twice. A retry of the same form (same submission_id) returns the logs it already made.
CREATE OR REPLACE FUNCTION public.submit_tree_treatments(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_sub  TEXT := NULLIF(p->>'submission_id', '');
  v_item JSONB;
  v_id   UUID;
  v_r    JSONB;
  v_err  JSONB;
  v_logs JSONB := '[]'::jsonb;
  v_dup  BOOLEAN := TRUE;
BEGIN
  IF v_sub IS NULL OR jsonb_typeof(p->'treatments') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'treatments') = 0 THEN
    RETURN jsonb_build_object('error', 'bad_request');
  END IF;
  -- The tree first, like every tree-locking RPC — so "is this step done?" can't race.
  PERFORM 1 FROM public.trees WHERE tree_id = p->>'tree_id' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'tree_not_found');
  END IF;

  BEGIN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p->'treatments') LOOP
      v_id := md5(v_sub || ':' || COALESCE(v_item->>'case_id', '') || ':' || COALESCE(v_item->>'step_id', ''))::uuid;
      IF NULLIF(v_item->>'step_id', '') IS NULL THEN
        v_r := jsonb_build_object('error', 'invalid_step');
      ELSIF NOT EXISTS (SELECT 1 FROM public.task_logs WHERE submission_id = v_id)
        AND EXISTS (SELECT 1 FROM public.case_todos t
                    WHERE t.case_id::text = v_item->>'case_id' AND t.step_id = v_item->>'step_id' AND t.done) THEN
        v_r := jsonb_build_object('error', 'step_already_done');
      ELSE
        v_r := public.submit_task_log((p - 'treatments') || jsonb_build_object(
          'task_def_id', 'problem_treat_v1', 'task_type', 'problem_treat', 'submission_id', v_id,
          'case_id', v_item->'case_id', 'step_id', v_item->'step_id', 'form_data', v_item->'form_data',
          'validation_status', v_item->'validation_status', 'validation_flags', v_item->'validation_flags'));
      END IF;
      IF v_r ? 'error' THEN
        v_err := v_r || jsonb_build_object('case_id', v_item->'case_id', 'step_id', v_item->'step_id');
        RAISE EXCEPTION USING ERRCODE = 'RT001', MESSAGE = 'tree treatments refused';
      END IF;
      v_logs := v_logs || to_jsonb(v_r->>'log_id');
      v_dup := v_dup AND COALESCE((v_r->>'duplicate')::boolean, FALSE);
    END LOOP;
  EXCEPTION WHEN SQLSTATE 'RT001' THEN
    RETURN v_err;
  END;

  RETURN jsonb_build_object('log_ids', v_logs, 'duplicate', v_dup);
END
$$;

REVOKE EXECUTE ON FUNCTION public.submit_tree_treatments(JSONB) FROM PUBLIC, anon, authenticated;
