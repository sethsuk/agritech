-- Zone spray hardening (independent review #4, Dec 2026). Re-runnable.
--  * Undoing a spray finds its treatments through an index, not a scan of task_logs.
--  * log_zone_spray locks trees in tree order (as every set/case RPC does), and
--    void_zone_spray walks its logs in the same order, so two sprays on one zone can't deadlock.
--  * A retried spray (lost response, double tap) answers with the real tree / treated counts;
--    two identical submits racing each other give a duplicate, not a unique-violation 500.
--  * A treatment log never stores an amount its own form (problem_treat_v1, max 10000) would
--    refuse, so a later correction of it isn't stuck.

CREATE INDEX IF NOT EXISTS idx_task_logs_zone_spray ON public.task_logs(zone_spray_id)
  WHERE zone_spray_id IS NOT NULL;

-- The answer for a spray that already exists (a retry): same shape as a fresh one.
CREATE OR REPLACE FUNCTION public.zone_spray_result(p_spray UUID)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('spray_id', z.spray_id, 'duplicate', TRUE,
    'trees', (SELECT COUNT(*) FROM public.trees t WHERE t.status = 'active' AND t.zone = z.zone AND t.side = z.side
              AND t.row_num BETWEEN z.row_from AND z.row_to),
    'treated', (SELECT COUNT(*) FROM public.task_logs l WHERE l.zone_spray_id = z.spray_id AND l.correction_of_log_id IS NULL))
  FROM public.zone_sprays z WHERE z.spray_id = p_spray
$$;

CREATE OR REPLACE FUNCTION public.log_zone_spray(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_spray UUID;
  v_trees INTEGER;
  v_treated INTEGER := 0;
  v_existing UUID;
  v_type TEXT := NULLIF(p->>'problem_type_id', '');
  -- spray_kinds, or 031's single spray_kind.
  v_raw JSONB := CASE WHEN jsonb_typeof(p->'spray_kinds') = 'array' THEN p->'spray_kinds'
                      WHEN NULLIF(p->>'spray_kind', '') IS NOT NULL THEN jsonb_build_array(p->>'spray_kind')
                      ELSE '[]'::jsonb END;
  v_kinds TEXT[];
  v_types TEXT[];
  v_from INTEGER := NULLIF(p->>'row_from', '')::int;
  v_to INTEGER := NULLIF(p->>'row_to', '')::int;
  v_whole BOOLEAN := FALSE;
  v_at TIMESTAMPTZ := (p->>'sprayed_at')::timestamptz;
  v_note TEXT;
  t RECORD;
  r JSONB;
BEGIN
  SELECT spray_id INTO v_existing FROM public.zone_sprays WHERE submission_id = NULLIF(p->>'submission_id', '')::uuid;
  IF FOUND THEN
    RETURN public.zone_spray_result(v_existing);
  END IF;
  IF v_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.problem_types WHERE problem_type_id = v_type AND active) THEN
    RETURN jsonb_build_object('error', 'invalid_problem_type');
  END IF;
  -- The kinds, de-duplicated and in the farm's order (so the same picks always store the same).
  SELECT COALESCE(array_agg(o.kind ORDER BY o.n), '{}') INTO v_kinds
  FROM unnest(ARRAY['hormone', 'insecticide', 'worm', 'fungicide', 'root_rot', 'flower_bud', 'fruit_enlarge', 'leafhopper'])
       WITH ORDINALITY AS o(kind, n)
  WHERE o.kind IN (SELECT jsonb_array_elements_text(v_raw));
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_raw) AS k WHERE k NOT IN ('hormone', 'insecticide', 'worm', 'fungicide', 'root_rot', 'flower_bud', 'fruit_enlarge', 'leafhopper')) THEN
    RETURN jsonb_build_object('error', 'invalid_spray_kind');
  END IF;
  v_types := CASE WHEN v_type IS NOT NULL THEN ARRAY[v_type]
             ELSE ARRAY(SELECT DISTINCT unnest(public.zone_spray_kind_problems(k)) FROM unnest(v_kinds) AS k) END;
  IF v_from IS NULL OR v_to IS NULL THEN
    -- The whole zone side: its first..last row of active trees.
    v_whole := TRUE;
    SELECT MIN(row_num), MAX(row_num) INTO v_from, v_to FROM public.trees
    WHERE status = 'active' AND zone = p->>'zone' AND side = p->>'side';
  END IF;
  SELECT COUNT(*) INTO v_trees FROM public.trees
  WHERE status = 'active' AND zone = p->>'zone' AND side = p->>'side'
    AND row_num BETWEEN v_from AND v_to;
  IF v_trees = 0 THEN
    RETURN jsonb_build_object('error', 'no_trees_in_range');
  END IF;

  BEGIN
  INSERT INTO public.zone_sprays (zone, side, row_from, row_to, whole_zone, spray_kind, spray_kinds, problem_type_id,
    products, amount, unit, photo_urls, note, worker_id, sprayed_at, submission_id)
  VALUES (p->>'zone', p->>'side', v_from, v_to, v_whole, v_kinds[1], v_kinds, v_type,
    COALESCE(ARRAY(SELECT jsonb_array_elements_text(p->'products')), '{}'),
    NULLIF(p->>'amount', '')::numeric, NULLIF(p->>'unit', ''),
    ARRAY(SELECT jsonb_array_elements_text(p->'photo_urls')), NULLIF(p->>'note', ''),
    (p->>'worker_id')::uuid, v_at, NULLIF(p->>'submission_id', '')::uuid)
  RETURNING spray_id INTO v_spray;
  EXCEPTION WHEN unique_violation THEN
    -- The same submission committed by a concurrent call (double tap): answer as a retry.
    SELECT spray_id INTO v_existing FROM public.zone_sprays WHERE submission_id = NULLIF(p->>'submission_id', '')::uuid;
    IF v_existing IS NULL THEN RAISE; END IF;
    RETURN public.zone_spray_result(v_existing);
  END;

  IF cardinality(v_types) > 0 THEN
    v_note := 'พ่นยาทั้งโซน ' || (p->>'zone') || (p->>'side')
              || CASE WHEN v_whole THEN '' ELSE ' แถว ' || v_from || '–' || v_to END
              || CASE WHEN 'root_rot' = ANY(v_kinds) THEN ' · พ่นรากเน่า' ELSE '' END
              || CASE WHEN 'leafhopper' = ANY(v_kinds) THEN ' · พ่นยาฆ่าเพลี้ยจักจั่น' ELSE '' END
              || COALESCE(' · ' || NULLIF(p->>'note', ''), '');
    FOR t IN
      SELECT * FROM (
      SELECT DISTINCT ON (c.case_id) c.case_id, c.tree_id, td.step_id
      FROM public.problem_cases c
      JOIN public.trees tr ON tr.tree_id = c.tree_id
      JOIN public.case_todos td ON td.case_id = c.case_id
      WHERE c.status = 'open' AND c.problem_type_id = ANY(v_types) AND tr.status = 'active'
        AND tr.zone = p->>'zone' AND tr.side = p->>'side'
        AND tr.row_num BETWEEN v_from AND v_to
        AND td.kind = 'treat' AND NOT td.done AND td.step_id IS NOT NULL
        AND (td.due_today OR td.overdue) -- "due_today" includes a first treatment's days allowed (T-107)
      ORDER BY c.case_id, td.due_date, td.step_id
      ) due ORDER BY due.tree_id, due.case_id -- tree order, like every other tree-locking RPC
    LOOP
      -- Lock the tree first (as submit_task_log will), then look again: a treatment of this
      -- step logged by hand since the list above was read must not get a second one.
      PERFORM 1 FROM public.trees WHERE tree_id = t.tree_id FOR UPDATE;
      IF EXISTS (SELECT 1 FROM public.case_todos d WHERE d.case_id = t.case_id AND d.step_id = t.step_id AND d.done) THEN
        CONTINUE;
      END IF;
      r := public.submit_task_log(jsonb_build_object(
        'tree_id', t.tree_id, 'task_def_id', 'problem_treat_v1', 'task_type', 'problem_treat',
        'worker_id', p->>'worker_id', 'case_id', t.case_id, 'step_id', t.step_id, 'zone_spray_id', v_spray,
        'submission_id', md5(v_spray::text || ':' || t.case_id::text)::uuid,
        'submitted_at', v_at, 'form_opened_at', v_at, 'qr_scanned_at', v_at, 'qr_value', '',
        'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
        'form_data', jsonb_strip_nulls(jsonb_build_object(
          'product', COALESCE(p->'products', '[]'::jsonb),
          -- "Who did it" (042) is required on the treatment form: the person who logged the spray.
          'doers', jsonb_build_array(p->>'worker_id'),
          -- Over the treatment form's own max: kept on the spray, left off the log.
          'amount', CASE WHEN NULLIF(p->>'amount', '')::numeric <= 10000 THEN NULLIF(p->>'amount', '')::numeric END,
          'unit', NULLIF(p->>'unit', ''),
          'photo_mix', p->'photo_urls'->>0,
          'note', v_note))));
      IF r ? 'error' THEN
        CONTINUE; -- e.g. the case closed meanwhile: skip it, the spray itself still stands
      END IF;
      v_treated := v_treated + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('spray_id', v_spray, 'trees', v_trees, 'treated', v_treated);
END
$$;

CREATE OR REPLACE FUNCTION public.void_zone_spray(p_spray UUID, p_actor UUID, p_staff BOOLEAN, p_reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  z public.zone_sprays;
  l RECORD;
  r JSONB;
BEGIN
  SELECT * INTO z FROM public.zone_sprays WHERE spray_id = p_spray FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  IF z.voided_at IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'already_voided');
  END IF;
  IF NOT p_staff AND (z.worker_id <> p_actor
      OR (z.sprayed_at AT TIME ZONE 'Asia/Bangkok')::date <> (NOW() AT TIME ZONE 'Asia/Bangkok')::date) THEN
    RETURN jsonb_build_object('error', 'correction_window_closed');
  END IF;
  FOR l IN SELECT log_id FROM public.task_logs WHERE zone_spray_id = p_spray AND correction_of_log_id IS NULL
           ORDER BY tree_id, log_id LOOP
    -- As staff: the spray's own rule (above) already decided who may undo it.
    r := public.void_task_log(l.log_id, p_actor, TRUE, COALESCE(p_reason, 'zone spray voided'));
  END LOOP;
  UPDATE public.zone_sprays SET voided_at = clock_timestamp(), voided_by = p_actor WHERE spray_id = p_spray;
  RETURN jsonb_build_object('spray_id', p_spray);
END
$$;

REVOKE EXECUTE ON FUNCTION public.zone_spray_result(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_zone_spray(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.void_zone_spray(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
