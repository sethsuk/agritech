-- Audit fixes (044): a correction keeps doers who have been deactivated since; the
-- dashboard's "trees to check" counts come back per zone side.

CREATE FUNCTION pg_temp.w(n int) RETURNS uuid LANGUAGE sql AS
$$ SELECT worker_id FROM public.workers WHERE active ORDER BY created_at OFFSET n LIMIT 1 $$;
CREATE FUNCTION pg_temp.treat(c uuid, form jsonb, secs int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_treat_v1', 'task_type', 'problem_treat',
    'worker_id', pg_temp.staff(), 'case_id', c, 'step_id', NULL,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;

DO $$
DECLARE
  a uuid := pg_temp.w(0); b uuid := pg_temp.w(1); x uuid := pg_temp.w(2); sup uuid := pg_temp.staff();
  c uuid; r jsonb; bare jsonb;
BEGIN
  ASSERT a IS NOT NULL AND b IS NOT NULL AND x IS NOT NULL, 'needs three active workers';
  c := (pg_temp.report_case('{"problem_type":"leaf_spot","severity":"1","photo_spot":["x"]}', 10)->>'case_id')::uuid;
  r := pg_temp.treat(c, jsonb_build_object('product', 'none', 'photo_mix', 'x', 'doers', jsonb_build_array(a, b)), 20);
  ASSERT r->>'error' IS NULL, 'treat: ' || r;

  -- B leaves the farm; fixing the record keeps B on it.
  UPDATE public.workers SET active = FALSE WHERE worker_id IN (b, x);
  ASSERT public.correct_task_log((r->>'log_id')::uuid, sup, TRUE,
           jsonb_build_object('product', 'none', 'photo_mix', 'y', 'doers', jsonb_build_array(a, b)), '{}', 'sql test')->>'error' IS NULL,
    'a correction may keep a since-deactivated doer';
  -- …but can't ADD someone who is no longer active.
  ASSERT public.correct_task_log((r->>'log_id')::uuid, sup, TRUE,
           jsonb_build_object('product', 'none', 'photo_mix', 'y', 'doers', jsonb_build_array(a, b, x)), '{}', 'sql test')->>'error'
         = 'invalid_doer', 'adding an inactive doer is refused';
  -- Shape is still checked.
  ASSERT public.correct_task_log((r->>'log_id')::uuid, sup, TRUE,
           '{"product":"none","photo_mix":"y","doers":[]}', '{}', 'sql test')->>'error' = 'invalid_doer', 'empty list';

  -- A record that named no one (zone-spray treatments before 042) counts its recorder as kept.
  bare := pg_temp.treat(c, '{"product":"none","photo_mix":"x"}', 30);
  ASSERT bare->>'error' IS NULL, 'bare treat: ' || bare;
  UPDATE public.workers SET active = FALSE WHERE worker_id = sup;
  ASSERT public.correct_task_log((bare->>'log_id')::uuid, sup, TRUE,
           jsonb_build_object('product', 'none', 'photo_mix', 'y', 'doers', jsonb_build_array(sup)), '{}', 'sql test')->>'error' IS NULL,
    'the recorder of a record with no doers may be named in its correction';
END $$;

-- "Trees to check" per zone side: an array, limited by p_sides.
DO $$
DECLARE all_sides jsonb := public.growth_check_counts(NULL);
BEGIN
  ASSERT jsonb_typeof(all_sides) = 'array', 'an array';
  ASSERT public.growth_check_counts('{}'::text[]) = '[]'::jsonb, 'an empty scope sees nothing';
  ASSERT NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.growth_check_counts(ARRAY['ZL'])) e
    WHERE e->>'zone' || (e->>'side') <> 'ZL'
  ), 'only the zone sides asked for';
  ASSERT (SELECT COALESCE(SUM((e->>'trees')::int), 0) FROM jsonb_array_elements(all_sides) e)
       = (SELECT COUNT(DISTINCT g.tree_id) FROM public.growth_targets g JOIN public.trees t USING (tree_id)
          WHERE g.nudge AND t.status = 'active'),
    'the counts add up to the trees with a nudge';
END $$;
