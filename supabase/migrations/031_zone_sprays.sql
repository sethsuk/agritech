-- Zone sprays (farm request, Dec 2026): "today the whole of AL rows 1–15 was sprayed for leaf
-- spot" — one record for a row range of a zone side, no scanning tree by tree. Trees that are
-- seriously ill are still logged one by one (their own problem case's forms).
--
-- Owner's ruling: a zone spray ALSO counts as the treatment for the open cases of the problem
-- it was sprayed for, on the trees it covered — each such case's earliest treatment step that
-- is due (and not done) gets a problem_treat log, so its to-do clears and its timeline shows
-- the spray. Those logs carry task_logs.zone_spray_id; voiding the spray voids them too.
-- Checks (follow-up visits) still need someone at each tree.
-- Re-runnable.

CREATE TABLE IF NOT EXISTS public.zone_sprays (
  spray_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone TEXT NOT NULL,
  side TEXT NOT NULL,
  row_from INTEGER NOT NULL CHECK (row_from >= 1),
  row_to INTEGER NOT NULL,
  CHECK (row_to >= row_from),
  -- What it was sprayed for (NULL = general care / prevention: no cases are treated).
  problem_type_id TEXT REFERENCES public.problem_types(problem_type_id),
  products TEXT[] NOT NULL DEFAULT '{}',
  amount NUMERIC CHECK (amount >= 0),
  unit TEXT,
  photo_urls TEXT[] NOT NULL CHECK (cardinality(photo_urls) BETWEEN 1 AND 4),
  note TEXT,
  worker_id UUID NOT NULL REFERENCES public.workers(worker_id),
  sprayed_at TIMESTAMPTZ NOT NULL,
  submission_id UUID UNIQUE,                -- a retry returns the first record
  voided_at TIMESTAMPTZ,
  voided_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_zone_sprays_zone ON public.zone_sprays(zone, side, sprayed_at DESC);

ALTER TABLE public.task_logs ADD COLUMN IF NOT EXISTS zone_spray_id UUID REFERENCES public.zone_sprays(spray_id);

-- Spray kinds (farm request, Dec 2026): one button per zone like watering, then "what was
-- sprayed" from the farm's 8 kinds. NULL on sprays logged before kinds existed. A whole-zone
-- spray stores the zone side's first..last row and whole_zone = TRUE.
ALTER TABLE public.zone_sprays ADD COLUMN IF NOT EXISTS spray_kind TEXT;
ALTER TABLE public.zone_sprays ADD COLUMN IF NOT EXISTS whole_zone BOOLEAN NOT NULL DEFAULT FALSE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'zone_sprays_kind_check') THEN
    ALTER TABLE public.zone_sprays ADD CONSTRAINT zone_sprays_kind_check CHECK (spray_kind IN
      ('hormone', 'insecticide', 'worm', 'fungicide', 'root_rot', 'flower_bud', 'fruit_enlarge', 'leafhopper'));
  END IF;
END $$;

-- The problems a spray kind treats (owner's ruling: only the clear matches). Every other kind
-- only records the spray.
CREATE OR REPLACE FUNCTION public.zone_spray_kind_problems(p_kind TEXT)
RETURNS TEXT[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE p_kind
    WHEN 'root_rot' THEN ARRAY['root_rot', 'base_rot']
    WHEN 'leafhopper' THEN ARRAY['leafhopper']
    ELSE ARRAY[]::text[] END
$$;

ALTER TABLE public.zone_sprays ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'zone_sprays_read') THEN
    CREATE POLICY zone_sprays_read ON public.zone_sprays FOR SELECT TO authenticated USING (TRUE);
  END IF;
END $$;

-- Log a zone spray: p = {zone, side, row_from?, row_to?, spray_kind?, problem_type_id?,
-- products[], amount?, unit?, photo_urls[], note?, worker_id, sprayed_at, submission_id}.
-- No rows = the whole zone side. Inserts the spray, then for every active tree in the range with
-- an open case of a problem it treats (the kind's problems, or problem_type_id from before
-- kinds), logs the case's earliest due, not-done treatment step through submit_task_log (which
-- locks the tree, checks the case, maintains rollups and syncs the case). One transaction.
-- Returns {spray_id, trees, treated} or {error}.
CREATE OR REPLACE FUNCTION public.log_zone_spray(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_spray UUID;
  v_trees INTEGER;
  v_treated INTEGER := 0;
  v_existing UUID;
  v_type TEXT := NULLIF(p->>'problem_type_id', '');
  v_kind TEXT := NULLIF(p->>'spray_kind', '');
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
  IF v_kind IS NOT NULL AND v_kind NOT IN ('hormone', 'insecticide', 'worm', 'fungicide', 'root_rot', 'flower_bud', 'fruit_enlarge', 'leafhopper') THEN
    RETURN jsonb_build_object('error', 'invalid_spray_kind');
  END IF;
  v_types := CASE WHEN v_type IS NOT NULL THEN ARRAY[v_type] ELSE public.zone_spray_kind_problems(v_kind) END;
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

  INSERT INTO public.zone_sprays (zone, side, row_from, row_to, whole_zone, spray_kind, problem_type_id, products,
    amount, unit, photo_urls, note, worker_id, sprayed_at, submission_id)
  VALUES (p->>'zone', p->>'side', v_from, v_to, v_whole, v_kind, v_type,
    COALESCE(ARRAY(SELECT jsonb_array_elements_text(p->'products')), '{}'),
    NULLIF(p->>'amount', '')::numeric, NULLIF(p->>'unit', ''),
    ARRAY(SELECT jsonb_array_elements_text(p->'photo_urls')), NULLIF(p->>'note', ''),
    (p->>'worker_id')::uuid, v_at, NULLIF(p->>'submission_id', '')::uuid)
  RETURNING spray_id INTO v_spray;

  IF cardinality(v_types) > 0 THEN
    v_note := 'พ่นยาทั้งโซน ' || (p->>'zone') || (p->>'side')
              || CASE WHEN v_whole THEN '' ELSE ' แถว ' || v_from || '–' || v_to END
              || CASE v_kind WHEN 'root_rot' THEN ' · พ่นรากเน่า' WHEN 'leafhopper' THEN ' · พ่นยาฆ่าเพลี้ยจักจั่น' ELSE '' END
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

-- Void a zone spray (a mistake): the spray is marked voided and every treatment it logged is
-- voided through void_task_log (so the case to-dos come back). A worker may void their own
-- spray on the Bangkok day it was logged; staff any, any time.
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
  FOR l IN SELECT log_id FROM public.task_logs WHERE zone_spray_id = p_spray AND correction_of_log_id IS NULL LOOP
    -- As staff: the spray's own rule (above) already decided who may undo it.
    r := public.void_task_log(l.log_id, p_actor, TRUE, COALESCE(p_reason, 'zone spray voided'));
  END LOOP;
  UPDATE public.zone_sprays SET voided_at = clock_timestamp(), voided_by = p_actor WHERE spray_id = p_spray;
  RETURN jsonb_build_object('spray_id', p_spray);
END
$$;

REVOKE EXECUTE ON FUNCTION public.log_zone_spray(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.zone_spray_kind_problems(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.void_zone_spray(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
