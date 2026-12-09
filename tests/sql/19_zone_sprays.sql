-- Zone sprays (031): one record for a row range; it counts as the due treatment of that
-- problem's open cases in range; a retry is idempotent; voiding brings the to-dos back.

CREATE FUNCTION pg_temp.spray(rows_from int, rows_to int, problem text, sub uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.log_zone_spray(jsonb_build_object(
    'zone', 'Z', 'side', 'L', 'row_from', rows_from, 'row_to', rows_to, 'problem_type_id', problem,
    'products', '["R44"]'::jsonb, 'amount', 40, 'unit', 'g', 'photo_urls', '["https://x/mix.jpg"]'::jsonb,
    'note', 'sql test', 'worker_id', pg_temp.worker(), 'sprayed_at', now() + interval '30 seconds', 'submission_id', sub))
$$;

DO $$
DECLARE
  rep jsonb; c uuid; r jsonb; again jsonb; sub uuid := gen_random_uuid();
BEGIN
  -- A leaf-spot case on ZQ1-1 (row 1): its day-0 treatment is due.
  rep := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report',
    'worker_id', pg_temp.worker(), 'submitted_at', now(), 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'QR_ZQ1-1_v1', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"problem_type":"leaf_spot","location":["leaf"],"severity":"1","photo_spot":"x"}'::jsonb));
  c := (rep->>'case_id')::uuid;
  ASSERT NOT (SELECT done FROM public.case_todos WHERE case_id = c AND step_id = 'leaf_spot_d0'), 'treatment due';

  -- Spraying rows 1–1 for leaf spot treats it.
  r := pg_temp.spray(1, 1, 'leaf_spot', sub);
  ASSERT r->>'error' IS NULL AND (r->>'treated')::int = 1 AND (r->>'trees')::int >= 1, 'spray: ' || r;
  ASSERT (SELECT done FROM public.case_todos WHERE case_id = c AND step_id = 'leaf_spot_d0'), 'treatment done by the spray';
  ASSERT (SELECT zone_spray_id FROM public.task_logs WHERE case_id = c AND task_type = 'problem_treat') = (r->>'spray_id')::uuid, 'treat log linked';
  ASSERT (SELECT qr_value FROM public.task_logs WHERE case_id = c AND task_type = 'problem_treat') = '', 'not scanned';

  -- A retry returns the same spray; spraying again treats nothing new (step already done).
  again := pg_temp.spray(1, 1, 'leaf_spot', sub);
  ASSERT (again->>'spray_id') = (r->>'spray_id') AND (again->>'duplicate')::boolean, 'idempotent retry';
  ASSERT (pg_temp.spray(1, 1, 'leaf_spot', gen_random_uuid())->>'treated')::int = 0, 'nothing more to treat';

  -- General care (no problem) treats no case; an empty range is refused.
  ASSERT (pg_temp.spray(1, 1, NULL, gen_random_uuid())->>'treated')::int = 0, 'general spray treats nothing';
  ASSERT pg_temp.spray(900, 901, 'leaf_spot', gen_random_uuid())->>'error' = 'no_trees_in_range', 'empty range refused';

  -- Voiding the first spray voids its treatment: the to-do comes back.
  ASSERT public.void_zone_spray((r->>'spray_id')::uuid, pg_temp.worker(), TRUE, 'mistake')->>'error' IS NULL, 'void';
  ASSERT NOT (SELECT done FROM public.case_todos WHERE case_id = c AND step_id = 'leaf_spot_d0'), 'treatment due again';
  ASSERT public.void_zone_spray((r->>'spray_id')::uuid, pg_temp.worker(), TRUE, 'again')->>'error' = 'already_voided', 'no double void';
END $$;

-- Spray kinds (farm request): no rows = the whole zone side; "root rot" treats root/base rot
-- cases, other kinds (fungicide, hormone…) only record the spray; an unknown kind is refused.
CREATE FUNCTION pg_temp.kind_spray(kind text, sub uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.log_zone_spray(jsonb_build_object(
    'zone', 'Z', 'side', 'L', 'spray_kind', kind, 'products', '[]'::jsonb,
    'photo_urls', '["https://x/mix.jpg"]'::jsonb, 'worker_id', pg_temp.worker(),
    'sprayed_at', now() + interval '30 seconds', 'submission_id', sub))
$$;

DO $$
DECLARE
  rep jsonb; c uuid; r jsonb;
BEGIN
  rep := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report',
    'worker_id', pg_temp.worker(), 'submitted_at', now(), 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'QR_ZQ1-1_v1', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"problem_type":"root_rot","location":["root"],"severity":"2","photo_spot":"x"}'::jsonb));
  c := (rep->>'case_id')::uuid;
  ASSERT c IS NOT NULL, 'root rot case: ' || rep;

  r := pg_temp.kind_spray('fungicide', gen_random_uuid());
  ASSERT r->>'error' IS NULL AND (r->>'treated')::int = 0, 'fungicide treats no case: ' || r;
  ASSERT (SELECT whole_zone AND spray_kind = 'fungicide' AND row_from = (SELECT MIN(row_num) FROM public.trees WHERE zone = 'Z' AND side = 'L' AND status = 'active')
          FROM public.zone_sprays WHERE spray_id = (r->>'spray_id')::uuid), 'whole zone stored with its rows';
  ASSERT NOT (SELECT done FROM public.case_todos WHERE case_id = c AND step_id = 'root_rot_w1'), 'still due';

  r := pg_temp.kind_spray('root_rot', gen_random_uuid());
  ASSERT r->>'error' IS NULL AND (r->>'treated')::int >= 1, 'root rot spray treats: ' || r;
  ASSERT (SELECT done FROM public.case_todos WHERE case_id = c AND step_id = 'root_rot_w1'), 'root rot week 1 done by the spray';

  ASSERT pg_temp.kind_spray('perfume', gen_random_uuid())->>'error' = 'invalid_spray_kind', 'unknown kind refused';
  ASSERT public.zone_spray_kind_problems('leafhopper') = ARRAY['leafhopper'], 'leafhopper kind';
END $$;

-- Several kinds in one spray (032, farm feedback): stored in the farm's order without repeats;
-- it treats the cases of every listed kind's problems (leafhopper here, among others); one unknown kind refuses the lot.
CREATE FUNCTION pg_temp.kinds_spray(kinds jsonb, sub uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.log_zone_spray(jsonb_build_object(
    'zone', 'Z', 'side', 'L', 'spray_kinds', kinds, 'products', '[]'::jsonb,
    'photo_urls', '["https://x/mix.jpg"]'::jsonb, 'worker_id', pg_temp.worker(),
    'sprayed_at', now() + interval '30 seconds', 'submission_id', sub))
$$;

DO $$
DECLARE
  rep jsonb; c uuid; r jsonb;
BEGIN
  rep := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report',
    'worker_id', pg_temp.worker(), 'submitted_at', now(), 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'QR_ZQ1-1_v1', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"problem_type":"leafhopper","location":["leaf"],"severity":"2","photo_spot":"x"}'::jsonb));
  c := (rep->>'case_id')::uuid;
  ASSERT c IS NOT NULL, 'leafhopper case: ' || rep::text;

  r := pg_temp.kinds_spray('["leafhopper","hormone","fungicide","hormone"]'::jsonb, gen_random_uuid());
  ASSERT r->>'error' IS NULL AND (r->>'treated')::int >= 1, 'mixed spray with leafhopper treats: ' || r::text;
  ASSERT (SELECT spray_kinds = ARRAY['hormone', 'fungicide', 'leafhopper'] AND spray_kind = 'hormone'
          FROM public.zone_sprays WHERE spray_id = (r->>'spray_id')::uuid), 'kinds stored in farm order, first in spray_kind';
  ASSERT (SELECT done FROM public.case_todos WHERE case_id = c AND step_id = 'leafhopper_d0'), 'leafhopper day 0 done by the mixed spray';

  ASSERT pg_temp.kinds_spray('["fungicide","perfume"]'::jsonb, gen_random_uuid())->>'error' = 'invalid_spray_kind', 'unknown kind in list refused';
  -- 031's one-kind form still works and fills spray_kinds.
  r := pg_temp.kind_spray('worm', gen_random_uuid());
  ASSERT (SELECT spray_kinds = ARRAY['worm'] FROM public.zone_sprays WHERE spray_id = (r->>'spray_id')::uuid), 'single kind stored as a list';
END $$;
