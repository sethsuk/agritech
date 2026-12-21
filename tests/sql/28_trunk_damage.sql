-- Broken / split trunk from physical damage (owner, 21 Dec 2026): a draft 7-step plan in
-- seed 03 (Burmese in 04). Seed data only — this checks the seed and that a report of it
-- opens a case with the day-0 treat step due today.
DO $$
DECLARE
  pt public.problem_types; days int[]; bad text[]; c uuid; first_todo record;
BEGIN
  SELECT * INTO pt FROM public.problem_types WHERE problem_type_id = 'trunk_damage';
  ASSERT pt.active AND pt.problem_group = 'other', 'trunk_damage is an active "other" problem';
  ASSERT pt.name_my IS DISTINCT FROM pt.name_th AND pt.close_criteria_my IS NOT NULL, 'Burmese name and close criteria (seed 04)';

  SELECT array_agg(day_offset ORDER BY day_offset) INTO days
    FROM public.problem_steps WHERE problem_type_id = 'trunk_damage' AND active;
  ASSERT days = '{0,3,7,14,21,28,42}', 'seven steps on the planned days: ' || days::text;
  ASSERT NOT EXISTS (SELECT 1 FROM public.problem_steps WHERE problem_type_id = 'trunk_damage' AND (confirmed OR action_my = action_th)),
    'all steps are drafts with Burmese text';

  SELECT array_agg(DISTINCT p) INTO bad
    FROM public.problem_steps s, unnest(s.suggested_products) p
   WHERE s.problem_type_id = 'trunk_damage'
     AND NOT EXISTS (SELECT 1 FROM public.products x WHERE x.product_id = p AND x.active);
  ASSERT bad IS NULL, 'every suggested product is in the register: ' || COALESCE(bad::text, '');

  c := (pg_temp.submit('problem_report_v1', 'problem_report',
    '{"problem_type":"trunk_damage","location":["trunk"],"severity":"3","photo_spot":"x"}', 10)->>'case_id')::uuid;
  ASSERT c IS NOT NULL, 'reporting it opens a case';
  SELECT * INTO first_todo FROM public.case_todos WHERE case_id = c AND step_id IS NOT NULL ORDER BY day_offset LIMIT 1;
  ASSERT first_todo.step_id = 'trunk_damage_d0' AND first_todo.kind = 'treat' AND first_todo.due_today,
    'the day-0 treat step is due today: ' || COALESCE(first_todo.step_id, 'none');
END $$;
