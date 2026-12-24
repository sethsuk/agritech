-- 044 — correctness fixes from the Dec 2026 audit. Additive and re-runnable.

-- check_new_doers — check_doers (042) for a correction: the list's shape is checked as
-- always, but people already named on the record (p_kept, an array of worker ids — the
-- record's doers, or its recorder when it named none) pass even if they have been
-- deactivated since. Otherwise a treatment naming someone who later left could never be
-- corrected without rewriting who did the work. Anyone ADDED must be an active worker.
CREATE OR REPLACE FUNCTION public.check_new_doers(p_form JSONB, p_kept JSONB)
RETURNS JSONB LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE
  v_raw JSONB := p_form->'doers';
  v_kept JSONB := CASE WHEN jsonb_typeof(p_kept) = 'array' THEN p_kept ELSE '[]'::jsonb END;
BEGIN
  IF v_raw IS NULL OR jsonb_typeof(v_raw) = 'null' THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(v_raw) <> 'array' OR jsonb_array_length(v_raw) = 0 THEN
    RETURN jsonb_build_object('error', 'invalid_doer');
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(v_raw) x
    WHERE CASE
      WHEN x !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN TRUE
      WHEN v_kept ? lower(x) OR v_kept ? x THEN FALSE
      ELSE NOT EXISTS (SELECT 1 FROM public.workers w WHERE w.worker_id = x::uuid AND w.active)
    END
  ) THEN
    RETURN jsonb_build_object('error', 'invalid_doer');
  END IF;
  RETURN NULL;
END
$$;
REVOKE EXECUTE ON FUNCTION public.check_new_doers(JSONB, JSONB) FROM PUBLIC, anon, authenticated;

-- growth_check_counts — the dashboard's "trees to check" link (041): active trees the bloom →
-- harvest guide says to go and look at, counted per zone side in SQL. The route used to read
-- growth_targets whole (capped at 1000 rows by PostgREST — at peak bloom every tree has an
-- open season) and then send every tree id back in a URL. p_sides = zone-side keys, NULL = all.
CREATE OR REPLACE FUNCTION public.growth_check_counts(p_sides TEXT[] DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('zone', c.zone, 'side', c.side, 'trees', c.trees) ORDER BY c.zone, c.side), '[]'::jsonb)
  FROM (
    SELECT t.zone, t.side, COUNT(DISTINCT t.tree_id)::int AS trees
    FROM public.growth_targets g
    JOIN public.trees t ON t.tree_id = g.tree_id
    WHERE g.nudge AND t.status = 'active'
      AND (p_sides IS NULL OR t.zone || t.side = ANY(p_sides))
    GROUP BY t.zone, t.side
  ) c
$$;
REVOKE EXECUTE ON FUNCTION public.growth_check_counts(TEXT[]) FROM PUBLIC, anon, authenticated;
