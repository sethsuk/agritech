-- Zone sprays with several kinds (farm feedback, Dec 2026): "why can I only pick one? it should
-- be any number" — the farm mixes e.g. insecticide + fungicide + hormone into one tank. A spray
-- now holds a list of kinds (spray_kinds); it treats the open cases of every listed kind's
-- problems. spray_kind (031) stays, filled with the first kind, so code that predates this
-- migration keeps reading something sensible. Re-runnable.

ALTER TABLE public.zone_sprays ADD COLUMN IF NOT EXISTS spray_kinds TEXT[] NOT NULL DEFAULT '{}';
UPDATE public.zone_sprays SET spray_kinds = ARRAY[spray_kind]
WHERE spray_kind IS NOT NULL AND cardinality(spray_kinds) = 0;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'zone_sprays_kinds_check') THEN
    ALTER TABLE public.zone_sprays ADD CONSTRAINT zone_sprays_kinds_check CHECK (spray_kinds <@ ARRAY
      ['hormone', 'insecticide', 'worm', 'fungicide', 'root_rot', 'flower_bud', 'fruit_enlarge', 'leafhopper']::text[]);
  END IF;
END $$;

-- Log a zone spray: p = {zone, side, row_from?, row_to?, spray_kinds[]? (or spray_kind, the
-- one-kind form from 031), problem_type_id?, products[], amount?, unit?, photo_urls[], note?,
-- worker_id, sprayed_at, submission_id}. No rows = the whole zone side. Inserts the spray, then
-- for every active tree in the range with an open case of a problem it treats (every kind's
-- problems, or problem_type_id from before kinds), logs the case's earliest due, not-done
-- treatment step through submit_task_log (which locks the tree, checks the case, maintains
-- rollups and syncs the case). One transaction. Returns {spray_id, trees, treated} or {error}.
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
    RETURN jsonb_build_object('spray_id', v_existing, 'duplicate', TRUE);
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

  INSERT INTO public.zone_sprays (zone, side, row_from, row_to, whole_zone, spray_kind, spray_kinds, problem_type_id,
    products, amount, unit, photo_urls, note, worker_id, sprayed_at, submission_id)
  VALUES (p->>'zone', p->>'side', v_from, v_to, v_whole, v_kinds[1], v_kinds, v_type,
    COALESCE(ARRAY(SELECT jsonb_array_elements_text(p->'products')), '{}'),
    NULLIF(p->>'amount', '')::numeric, NULLIF(p->>'unit', ''),
    ARRAY(SELECT jsonb_array_elements_text(p->'photo_urls')), NULLIF(p->>'note', ''),
    (p->>'worker_id')::uuid, v_at, NULLIF(p->>'submission_id', '')::uuid)
  RETURNING spray_id INTO v_spray;

  IF cardinality(v_types) > 0 THEN
    v_note := 'พ่นยาทั้งโซน ' || (p->>'zone') || (p->>'side')
              || CASE WHEN v_whole THEN '' ELSE ' แถว ' || v_from || '–' || v_to END
              || CASE WHEN 'root_rot' = ANY(v_kinds) THEN ' · พ่นรากเน่า' ELSE '' END
              || CASE WHEN 'leafhopper' = ANY(v_kinds) THEN ' · พ่นยาฆ่าเพลี้ยจักจั่น' ELSE '' END
              || COALESCE(' · ' || NULLIF(p->>'note', ''), '');
    FOR t IN
      SELECT DISTINCT ON (c.case_id) c.case_id, c.tree_id, td.step_id
      FROM public.problem_cases c
      JOIN public.trees tr ON tr.tree_id = c.tree_id
      JOIN public.case_todos td ON td.case_id = c.case_id
      WHERE c.status = 'open' AND c.problem_type_id = ANY(v_types) AND tr.status = 'active'
        AND tr.zone = p->>'zone' AND tr.side = p->>'side'
        AND tr.row_num BETWEEN v_from AND v_to
        AND td.kind = 'treat' AND NOT td.done AND td.step_id IS NOT NULL
        AND td.due_date <= (v_at AT TIME ZONE 'Asia/Bangkok')::date
      ORDER BY c.case_id, td.due_date, td.step_id
    LOOP
      r := public.submit_task_log(jsonb_build_object(
        'tree_id', t.tree_id, 'task_def_id', 'problem_treat_v1', 'task_type', 'problem_treat',
        'worker_id', p->>'worker_id', 'case_id', t.case_id, 'step_id', t.step_id, 'zone_spray_id', v_spray,
        'submission_id', md5(v_spray::text || ':' || t.case_id::text)::uuid,
        'submitted_at', v_at, 'form_opened_at', v_at, 'qr_scanned_at', v_at, 'qr_value', '',
        'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
        'form_data', jsonb_strip_nulls(jsonb_build_object(
          'product', COALESCE(p->'products', '[]'::jsonb),
          'amount', NULLIF(p->>'amount', '')::numeric,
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

REVOKE EXECUTE ON FUNCTION public.log_zone_spray(JSONB) FROM PUBLIC, anon, authenticated;
