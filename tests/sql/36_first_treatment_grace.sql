-- Days allowed on a step (T-107, problem_steps.grace_days): a problem's first treatment shows at
-- once but is only overdue after its days are up; and the sunburn plan has one first step.

CREATE FUNCTION pg_temp.started(c uuid, days int) RETURNS void LANGUAGE sql AS
$$ UPDATE public.problem_cases SET plan_started_at = now() - make_interval(days => days), opened_at = now() - make_interval(days => days) WHERE case_id = c $$;
CREATE FUNCTION pg_temp.todo(c uuid, step text) RETURNS public.case_todos LANGUAGE sql AS
$$ SELECT * FROM public.case_todos WHERE case_id = c AND step_id = step $$;
CREATE FUNCTION pg_temp.listed(c uuid) RETURNS public.problem_case_list LANGUAGE sql AS
$$ SELECT * FROM public.problem_case_list WHERE case_id = c $$;
CREATE FUNCTION pg_temp.treat(c uuid, step text, secs int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object('tree_id', 'ZQ1-1', 'task_def_id', 'problem_treat_v1', 'task_type', 'problem_treat',
    'worker_id', pg_temp.worker(), 'case_id', c, 'step_id', step, 'submitted_at', now() + make_interval(secs => secs),
    'form_opened_at', now(), 'qr_scanned_at', now(), 'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"photo_mix":"x"}'::jsonb))
$$;

DO $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Bangkok')::date;
  c uuid; c2 uuid; t public.case_todos; g int; b public.worker_problem_timeliness; a public.worker_problem_timeliness; z0 int; z1 int; r jsonb;
BEGIN
  SELECT DISTINCT grace_days INTO STRICT g FROM public.problem_steps WHERE active AND kind = 'treat' AND day_offset = 0;
  ASSERT g > 0, 'every first treatment has the same days allowed';
  ASSERT NOT EXISTS (SELECT 1 FROM public.problem_steps WHERE active AND grace_days <> 0 AND NOT (kind = 'treat' AND day_offset = 0)), 'only first treatments';

  c := (pg_temp.report_case('{"problem_type":"leaf_spot","severity":"1","photo_spot":["x"]}', 0)->>'case_id')::uuid;
  PERFORM pg_temp.started(c, 0);
  t := pg_temp.todo(c, 'leaf_spot_d0');
  ASSERT t.due_today AND NOT t.overdue AND t.due_date = today + g, 'day 0: to do now, by the last allowed day: ' || t::text;
  ASSERT NOT (pg_temp.todo(c, 'leaf_spot_c3')).due_today, 'a later step still waits for its own day';
  -- T-108: the lists know it can be done today, so they don't say "next … on <the last day>".
  ASSERT (pg_temp.listed(c)).due_now = today + g, 'the list says do it by the last day: ' || pg_temp.listed(c)::text;

  PERFORM pg_temp.started(c, g);
  t := pg_temp.todo(c, 'leaf_spot_d0');
  ASSERT t.due_today AND NOT t.overdue AND t.due_date = today, 'last allowed day: still not overdue';
  ASSERT (SELECT oldest_overdue IS NULL OR oldest_overdue >= today - g FROM public.problem_case_list WHERE case_id = c), 'list agrees';

  PERFORM pg_temp.started(c, g + 1);
  t := pg_temp.todo(c, 'leaf_spot_d0');
  ASSERT t.overdue AND NOT t.due_today AND t.due_date = today - 1, 'the day after: overdue by one day';
  ASSERT (pg_temp.listed(c)).oldest_overdue = today - 1, 'and the list says how late';

  -- On time / late follow the same date, for the person and for the zone.
  c2 := (pg_temp.report_case('{"problem_type":"pink_disease","severity":"1","photo_spot":["x"]}', 1)->>'case_id')::uuid;
  PERFORM pg_temp.started(c2, g);
  SELECT * INTO b FROM public.worker_problem_timeliness WHERE worker_id = pg_temp.worker();
  SELECT on_time_30d INTO z0 FROM public.zone_problem_progress WHERE zone = 'Z' AND side = 'L';
  PERFORM pg_temp.treat(c2, 'pink_disease_d0', 20);
  PERFORM pg_temp.treat(c, 'leaf_spot_d0', 30);
  SELECT * INTO a FROM public.worker_problem_timeliness WHERE worker_id = pg_temp.worker();
  SELECT on_time_30d INTO z1 FROM public.zone_problem_progress WHERE zone = 'Z' AND side = 'L';
  ASSERT a.on_time = b.on_time + 1 AND a.late = b.late + 1, 'on time within the days allowed, late after';
  ASSERT z1 = z0 + 1, 'the zone''s on-time count agrees';

  -- A zone spray on day 0 still counts as the first treatment, before its last allowed day.
  c := (pg_temp.report_case('{"problem_type":"leafhopper","severity":"1","photo_spot":["x"]}', 2)->>'case_id')::uuid;
  r := public.log_zone_spray(jsonb_build_object('zone', 'Z', 'side', 'L', 'row_from', 1, 'row_to', 1, 'spray_kind', 'leafhopper',
    'products', '["none"]'::jsonb, 'photo_urls', '["https://x/mix.jpg"]'::jsonb, 'worker_id', pg_temp.worker(),
    'sprayed_at', now() + interval '30 seconds', 'submission_id', gen_random_uuid()));
  ASSERT (r->>'treated')::int = 1, 'sprayed on day 0: ' || r;

  -- T-108: with the first treatment done, nothing is due today and the next step has its date.
  ASSERT (pg_temp.listed(c)).due_now IS NULL AND (pg_temp.listed(c)).next_due > today, 'nothing to do today: ' || pg_temp.listed(c)::text;

  -- T-108: the severity follow-up is written in each language (Burmese used to show Thai).
  c := (pg_temp.report_case('{"problem_type":"thrips","severity":"3","photo_spot":["x"]}', 3)->>'case_id')::uuid;
  SELECT * INTO STRICT t FROM public.case_todos WHERE case_id = c AND step_id IS NULL;
  ASSERT t.action_my !~ '[ก-๙]' AND t.action_my LIKE '%3%' AND t.action_th LIKE '%3%', 'Burmese follow-up: ' || t.action_my;
  ASSERT t.due_date = today + 1 AND (pg_temp.listed(c)).next_due = today + 1 AND (pg_temp.listed(c)).due_now = today + g,
    'the first treatment can be done today, whatever check comes sooner: ' || pg_temp.listed(c)::text;

  -- Sunburn: the young-trees-only shade netting is part of the first step, not a second to-do.
  ASSERT (SELECT count(*) FROM public.problem_steps WHERE problem_type_id = 'sunburn' AND active AND day_offset = 0) = 1, 'one first step';
  ASSERT (SELECT action_th LIKE '%ต้นเล็ก%สแลน%' AND action_en LIKE '%Young trees only%' AND action_my <> action_th
          FROM public.problem_steps WHERE step_id = 'sunburn_d0'), 'and it still covers young trees';
END $$;
