-- Bloom → harvest stage guide (owner + farm, 21 Dec 2026). Additive and re-runnable.
--
-- The farm's Monthong sheet (แผนดูแลทุเรียนหมอนทอง หลังดอกบาน) counts days from the first
-- bloom. The owner wants it observation-driven: a worker picks the stage they SEE and the
-- app says what to do. The flow on the tree:
--   1. the first flower opens → a bloom log, ONCE per tree per season (no ribbon, no count);
--   2. flowers, then three rounds of fruit thinning — the tree is handled as one whole;
--   3. after the last thinning, ribbons on the kept fruit: one colour = one group of fruit
--      at the same stage (a `sets` row), counted then (ribbon_tag logs, one per colour);
--   4. each group goes its own way to harvest.
-- Stages, their "looks like" signs and instructions are seed data (seed 06). Nothing here is
-- ever "overdue": growth_nudges only suggests trees to go and look at, by the sheet's days,
-- each tree / group on its own clock (see growth_targets).

-- ---------------------------------------------------------------------------------
-- The stages (seed 06). level 'tree' = before ribbons, 'group' = one ribbon colour.
-- day_from / day_to: the sheet's day range — a hint, and the nudge clock.
-- records_with: a stage recorded by its own form (bloom / ribbons / harvest) rather than
-- "I did this" (stage_check). staff_approval: the supervisor approves (stage "mature").
-- ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.growth_stages (
  stage_id TEXT PRIMARY KEY,
  sort INTEGER NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('tree', 'group')),
  day_from INTEGER NOT NULL CHECK (day_from >= 0),
  day_to INTEGER NOT NULL,
  CHECK (day_to >= day_from),
  icon TEXT NOT NULL,
  name_th TEXT NOT NULL, name_my TEXT NOT NULL, name_en TEXT NOT NULL,
  looks_th TEXT NOT NULL, looks_my TEXT NOT NULL, looks_en TEXT NOT NULL,
  todo_th TEXT NOT NULL, todo_my TEXT NOT NULL, todo_en TEXT NOT NULL,
  caution_th TEXT, caution_my TEXT, caution_en TEXT,
  suggested_products TEXT[] NOT NULL DEFAULT '{}',
  no_product BOOLEAN NOT NULL DEFAULT FALSE,
  records_with TEXT REFERENCES public.task_definitions(task_def_id),
  staff_approval BOOLEAN NOT NULL DEFAULT FALSE,
  confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

-- "I did this" for a stage: the stage it records (root rows; signed into the log token).
ALTER TABLE public.task_logs ADD COLUMN IF NOT EXISTS stage_id TEXT REFERENCES public.growth_stages(stage_id);
CREATE INDEX IF NOT EXISTS idx_task_logs_stage ON public.task_logs(tree_id, submitted_at) WHERE stage_id IS NOT NULL;

-- A ribbon group's season: the first-bloom log it was tied under. NULL on sets made by the
-- old bloom form (their bloom_log_id IS that season's bloom).
ALTER TABLE public.sets ADD COLUMN IF NOT EXISTS season_log_id UUID REFERENCES public.task_logs(log_id);
CREATE INDEX IF NOT EXISTS idx_sets_season ON public.sets(season_log_id) WHERE season_log_id IS NOT NULL;

-- A supervisor's word on a group that looks mature: approve the harvest, or "not yet".
CREATE TABLE IF NOT EXISTS public.set_actions (
  action_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id UUID NOT NULL REFERENCES public.sets(set_id),
  action TEXT NOT NULL CHECK (action IN ('approve_harvest', 'not_yet')),
  actor UUID NOT NULL REFERENCES public.users(id),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_set_actions_set ON public.set_actions(set_id, created_at);

ALTER TABLE public.growth_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.set_actions ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'growth_stages_read') THEN
    CREATE POLICY growth_stages_read ON public.growth_stages FOR SELECT TO authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'set_actions_read') THEN
    CREATE POLICY set_actions_read ON public.set_actions FOR SELECT TO authenticated USING (TRUE);
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Seasons. A tree's current season is its latest effective first-bloom log. It is OPEN
-- until it's over 200 days old, or its ribbon groups are all closed (picked out / failed).
-- One season at a time: a second bloom on an open season is refused (submit_task_log).
-- Groups of a season: sets tied under it, or (old data) the set its bloom log created.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.open_seasons WITH (security_invoker = true) AS
WITH latest AS (
  SELECT DISTINCT ON (e.tree_id) e.tree_id, e.log_id AS season_log_id, e.submitted_at AS bloom_at,
         (e.submitted_at AT TIME ZONE 'Asia/Bangkok')::date AS bloom_date
  FROM public.effective_task_logs e
  WHERE e.task_type = 'bloom_log'
  ORDER BY e.tree_id, e.submitted_at DESC
)
SELECT l.*,
  ((NOW() AT TIME ZONE 'Asia/Bangkok')::date - l.bloom_date) AS day_n,
  EXISTS (SELECT 1 FROM public.sets s
          WHERE (s.season_log_id = l.season_log_id OR s.bloom_log_id = l.season_log_id)
            AND s.close_reason IS DISTINCT FROM 'bloom_voided') AS has_groups
FROM latest l
WHERE l.bloom_date > (NOW() AT TIME ZONE 'Asia/Bangkok')::date - 200
  AND NOT (
    EXISTS (SELECT 1 FROM public.sets s
            WHERE (s.season_log_id = l.season_log_id OR s.bloom_log_id = l.season_log_id)
              AND s.close_reason IS DISTINCT FROM 'bloom_voided')
    AND NOT EXISTS (SELECT 1 FROM public.sets s
                    WHERE (s.season_log_id = l.season_log_id OR s.bloom_log_id = l.season_log_id)
                      AND s.closed_at IS NULL));

CREATE OR REPLACE FUNCTION public.open_season_of(p_tree TEXT)
RETURNS TABLE (season_log_id UUID, bloom_at TIMESTAMPTZ, bloom_date DATE)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT s.season_log_id, s.bloom_at, s.bloom_date FROM public.open_seasons s WHERE s.tree_id = p_tree
$$;

-- Ribbon groups tied under this bloom that still count (a voided ribbon log's group doesn't):
-- the bloom can't be voided while there are any.
CREATE OR REPLACE FUNCTION public.season_has_groups(p_bloom UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.sets s
                 WHERE s.season_log_id = p_bloom AND s.close_reason IS DISTINCT FROM 'bloom_voided')
$$;

-- A stage_check must name an active stage that is recorded by "I did this", at the right
-- level: a tree stage needs the tree's open season (and no group); a group stage an open
-- group on this tree. Returns an error object, or NULL when fine.
CREATE OR REPLACE FUNCTION public.check_stage_log(p_tree TEXT, p_stage TEXT, p_set UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE
  st public.growth_stages;
BEGIN
  SELECT * INTO st FROM public.growth_stages WHERE stage_id = p_stage AND active;
  IF NOT FOUND OR st.records_with IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'invalid_stage');
  END IF;
  IF st.level = 'tree' THEN
    IF p_set IS NOT NULL THEN
      RETURN jsonb_build_object('error', 'invalid_stage');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.open_seasons WHERE tree_id = p_tree) THEN
      RETURN jsonb_build_object('error', 'no_bloom_recorded');
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.sets WHERE set_id = p_set AND tree_id = p_tree AND closed_at IS NULL) THEN
    RETURN jsonb_build_object('error', 'set_not_open');
  END IF;
  RETURN NULL;
END
$$;

-- ---------------------------------------------------------------------------------
-- submit_ribbon_tags — one ribbon form (a count per colour) → one ribbon_tag log and one
-- group per colour, in ONE transaction (the 029 pattern): any refusal saves nothing.
-- Colours go in the farm's order (red → yellow → blue → white, lib/ribbons.ts). The first
-- keeps the token's submission id; the others derive theirs from it, so a retry returns the
-- same logs. submit_task_log tags each group with the season it was tied under.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_ribbon_tags(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_raw    JSONB := p->'form_data'->'ribbon_counts';
  v_sub    TEXT := NULLIF(p->>'submission_id', '');
  v_colors TEXT[];
  v_p      JSONB;
  v_r      JSONB;
  v_first  JSONB;
  v_err    JSONB;
  v_logs   JSONB := '[]'::jsonb;
  v_sets   JSONB := '[]'::jsonb;
  i        INTEGER;
BEGIN
  IF jsonb_typeof(v_raw) <> 'object' THEN
    RETURN jsonb_build_object('error', 'empty_ribbons');
  END IF;
  v_colors := ARRAY(
    SELECT key FROM jsonb_each_text(v_raw)
    WHERE value ~ '^\d+$' AND value::int > 0
    ORDER BY array_position(ARRAY['red', 'yellow', 'blue', 'white'], key) NULLS LAST, key);
  IF COALESCE(array_length(v_colors, 1), 0) = 0 THEN
    RETURN jsonb_build_object('error', 'empty_ribbons');
  END IF;

  BEGIN
    FOR i IN 1 .. array_length(v_colors, 1) LOOP
      v_p := jsonb_set(p, '{form_data,ribbon_counts}', jsonb_build_object(v_colors[i], (v_raw->>v_colors[i])::int));
      IF v_sub IS NOT NULL AND i > 1 THEN
        v_p := jsonb_set(v_p, '{submission_id}', to_jsonb(md5(v_sub || ':' || v_colors[i])::uuid::text));
      END IF;
      v_r := public.submit_task_log(v_p);
      IF v_r ? 'error' THEN
        v_err := v_r;
        RAISE EXCEPTION USING ERRCODE = 'RT001', MESSAGE = 'ribbon tags refused';
      END IF;
      IF i = 1 THEN v_first := v_r; END IF;
      v_logs := v_logs || to_jsonb(v_r->>'log_id');
      v_sets := v_sets || COALESCE(v_r->'set_id', 'null'::jsonb);
    END LOOP;
  EXCEPTION WHEN SQLSTATE 'RT001' THEN
    RETURN v_err;
  END;

  RETURN v_first || jsonb_build_object('log_ids', v_logs, 'set_ids', v_sets);
END
$$;

-- ---------------------------------------------------------------------------------
-- manager_set_action — a supervisor approves a group's harvest, or says "not yet".
-- Guidance only (the harvest form isn't locked). Takes the tree lock like set writes.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manager_set_action(p_set UUID, p_actor UUID, p_action TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_set public.sets;
BEGIN
  IF p_action NOT IN ('approve_harvest', 'not_yet') THEN
    RETURN jsonb_build_object('error', 'bad_request');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_actor AND role <> 'worker') THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;
  SELECT * INTO v_set FROM public.sets WHERE set_id = p_set;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v_set.tree_id FOR UPDATE;
  IF v_set.closed_at IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'set_not_open');
  END IF;
  INSERT INTO public.set_actions (set_id, action, actor, note) VALUES (p_set, p_action, p_actor, NULLIF(btrim(p_note), ''));
  RETURN jsonb_build_object('set_id', p_set, 'action', p_action);
END
$$;

-- ---------------------------------------------------------------------------------
-- growth_stage_events — every record that says what stage a tree (set_id NULL) or a ribbon
-- group was in, and when:
--   tree:  the first bloom (bloom), "I did this" on a tree stage, the ribbons (last_thinning)
--   group: its ribbon log (last_thinning), "I did this" on a group stage, a harvest
--          (harvest), a supervisor's approval (harvest) or "not yet" (mature)
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.growth_stage_events WITH (security_invoker = true) AS
SELECT e.tree_id, NULL::uuid AS set_id, 'bloom'::text AS stage_id, e.submitted_at AS at, e.log_id, e.worker_name
FROM public.effective_task_logs e WHERE e.task_type = 'bloom_log'
UNION ALL
SELECT e.tree_id, l.set_id, l.stage_id, e.submitted_at, e.log_id, e.worker_name
FROM public.effective_task_logs e JOIN public.task_logs l ON l.log_id = e.log_id
WHERE e.task_type = 'stage_check' AND l.stage_id IS NOT NULL
UNION ALL
SELECT e.tree_id, NULL::uuid, 'last_thinning', e.submitted_at, e.log_id, e.worker_name
FROM public.effective_task_logs e WHERE e.task_type = 'ribbon_tag'
UNION ALL
SELECT s.tree_id, s.set_id, 'last_thinning', e.submitted_at, e.log_id, e.worker_name
FROM public.sets s JOIN public.effective_task_logs e ON e.log_id = s.bloom_log_id
UNION ALL
SELECT e.tree_id, e.set_id, 'harvest', e.submitted_at, e.log_id, e.worker_name
FROM public.effective_task_logs e WHERE e.task_type = 'harvest' AND e.set_id IS NOT NULL
UNION ALL
SELECT s.tree_id, a.set_id, CASE a.action WHEN 'approve_harvest' THEN 'harvest' ELSE 'mature' END,
       a.created_at, NULL::uuid,
       CASE WHEN NULLIF(btrim(u.display_name_en), '') IS NULL OR btrim(u.display_name_en) = u.display_name
            THEN u.display_name ELSE u.display_name || ' (' || btrim(u.display_name_en) || ')' END
FROM public.set_actions a JOIN public.sets s ON s.set_id = a.set_id LEFT JOIN public.users u ON u.id = a.actor;

-- ---------------------------------------------------------------------------------
-- growth_targets — one row per thing to look at: each tree with an open season that has no
-- ribbons yet (set_id NULL), and each open ribbon group. Its clock:
--   effective day = the last recorded stage's day_from + days since that record
--                   (a tree with nothing recorded since its bloom = days since bloom)
--   expected      = the latest stage of its level whose day_from ≤ the effective day
--   nudge         = expected is later than the last recorded stage
-- So picking an earlier stage than the calendar says pushes that tree's next nudge later.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.growth_targets WITH (security_invoker = true) AS
WITH targets AS (
  SELECT o.tree_id, NULL::uuid AS set_id, NULL::generation_color AS color, o.season_log_id, o.bloom_date, o.bloom_at, 'tree'::text AS level
  FROM public.open_seasons o WHERE NOT o.has_groups
  UNION ALL
  SELECT s.tree_id, s.set_id, s.color, COALESCE(s.season_log_id, s.bloom_log_id), s.bloom_date, NULL::timestamptz, 'group'
  FROM public.sets s WHERE s.closed_at IS NULL
), last AS (
  SELECT t.*, ev.stage_id AS last_stage_id, ev.at AS last_at
  FROM targets t
  LEFT JOIN LATERAL (
    SELECT g.stage_id, g.at FROM public.growth_stage_events g
    WHERE g.tree_id = t.tree_id
      AND g.set_id IS NOT DISTINCT FROM t.set_id
      AND (t.level = 'group' OR g.at >= t.bloom_at)
    ORDER BY g.at DESC LIMIT 1
  ) ev ON TRUE
), clock AS (
  SELECT l.*, ls.sort AS last_sort,
    COALESCE(ls.day_from, 0)
      + ((NOW() AT TIME ZONE 'Asia/Bangkok')::date
         - COALESCE((l.last_at AT TIME ZONE 'Asia/Bangkok')::date, l.bloom_date)) AS effective_day
  FROM last l LEFT JOIN public.growth_stages ls ON ls.stage_id = l.last_stage_id
)
SELECT c.tree_id, c.set_id, c.color, c.season_log_id, c.bloom_date, c.level,
  ((NOW() AT TIME ZONE 'Asia/Bangkok')::date - c.bloom_date) AS day_n,
  c.last_stage_id, c.last_at, c.effective_day,
  x.stage_id AS expected_stage_id,
  (x.stage_id IS NOT NULL AND x.sort > COALESCE(c.last_sort, 0)) AS nudge
FROM clock c
LEFT JOIN LATERAL (
  SELECT g.stage_id, g.sort FROM public.growth_stages g
  WHERE g.active AND g.level = c.level AND g.day_from <= c.effective_day
  ORDER BY g.sort DESC LIMIT 1
) x ON TRUE;

-- /today's "go and check" list: one row per tree with something to look at (its tree stage,
-- or its ribbon groups in farm order), own zones first. Built in SQL so it never truncates
-- at PostgREST's 1000-row cap; the first p_limit rows plus the true total.
CREATE OR REPLACE FUNCTION public.growth_nudges(p_zones TEXT[], p_limit INTEGER)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH n AS (
    SELECT g.*, t.zone, t.side, t.row_num, t.position, t.zone = ANY(COALESCE(p_zones, '{}')) AS own_zone
    FROM public.growth_targets g JOIN public.trees t ON t.tree_id = g.tree_id AND t.status = 'active'
    WHERE g.nudge
  ), trees AS (
    SELECT tree_id, zone, side, row_num, position, bool_or(own_zone) AS own_zone,
      jsonb_agg(jsonb_build_object('set_id', set_id, 'color', color, 'expected_stage_id', expected_stage_id,
                                   'last_stage_id', last_stage_id, 'day_n', day_n)
                ORDER BY set_id IS NOT NULL, array_position(ARRAY['red', 'yellow', 'blue', 'white'], color::text)) AS items
    FROM n GROUP BY tree_id, zone, side, row_num, position
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM trees),
    'rows', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('tree_id', t.tree_id, 'zone', t.zone, 'ownZone', t.own_zone, 'items', t.items)
                       ORDER BY t.own_zone DESC, t.zone, t.side, t.row_num, t.position)
      FROM (SELECT * FROM trees ORDER BY own_zone DESC, zone, side, row_num, position LIMIT p_limit) t
    ), '[]'::jsonb))
$$;

REVOKE EXECUTE ON FUNCTION public.open_season_of(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.season_has_groups(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_stage_log(TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.submit_ribbon_tags(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_set_action(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.growth_nudges(TEXT[], INTEGER) FROM PUBLIC, anon, authenticated;
