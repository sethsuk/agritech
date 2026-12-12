-- One report naming several problems (029): one report log + case + alert per problem, in
-- one transaction; a refused problem saves nothing; a retry returns the same logs.

CREATE FUNCTION pg_temp.report(form jsonb, secs int, submission uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_problem_report(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report',
    'worker_id', pg_temp.worker(), 'submission_id', submission,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;
CREATE FUNCTION pg_temp.live_cases() RETURNS int LANGUAGE sql AS
$$ SELECT count(*)::int FROM public.problem_cases WHERE tree_id = 'ZQ1-1' AND status IN ('open','ready_to_close') $$;

DO $$
DECLARE
  sub uuid := gen_random_uuid();
  r jsonb; again jsonb;
  photos jsonb := '["https://x/a.jpg","https://x/b.jpg","https://x/c.jpg"]';
BEGIN
  r := pg_temp.report(jsonb_build_object('problem_type', '["root_rot","thrips"]'::jsonb,
         'location', '["root","leaf"]'::jsonb, 'severity', '3', 'photo_spot', photos), 10, sub);
  ASSERT r->>'error' IS NULL, 'multi report failed: ' || r;
  ASSERT jsonb_array_length(r->'log_ids') = 2 AND jsonb_array_length(r->'case_ids') = 2, 'two logs, two cases';
  ASSERT pg_temp.live_cases() = 2, 'two live cases';
  ASSERT (SELECT array_agg(problem_type_id ORDER BY problem_type_id) FROM public.problem_cases WHERE tree_id = 'ZQ1-1')
         = ARRAY['root_rot','thrips'], 'one case per problem';
  -- Each report log holds one problem (a string) and the shared photos / severity.
  ASSERT (SELECT bool_and(jsonb_typeof(form_data->'problem_type') = 'string' AND form_data->'photo_spot' = photos
                          AND form_data->>'severity' = '3')
          FROM public.task_logs WHERE log_id IN (SELECT jsonb_array_elements_text(r->'log_ids')::uuid)), 'split form data';
  ASSERT (SELECT count(*) FROM public.alerts WHERE tree_id = 'ZQ1-1' AND subtype = 'problem_reported' AND tier = 'tier_1') = 2,
    'one tier-1 alert per problem';

  -- A retry of the same submission returns the same logs, inserting nothing.
  again := pg_temp.report(jsonb_build_object('problem_type', '["root_rot","thrips"]'::jsonb,
             'location', '["root"]'::jsonb, 'severity', '3', 'photo_spot', photos), 20, sub);
  ASSERT again->'log_ids' = r->'log_ids', 'retry returns the same logs';
  ASSERT (again->>'duplicate')::boolean, 'retry flagged duplicate';
  ASSERT pg_temp.live_cases() = 2, 'retry adds no case';

  -- A list where one problem is already open and this worker reported it saves none of it.
  r := pg_temp.report(jsonb_build_object('problem_type', '["leaf_spot","thrips"]'::jsonb,
         'location', '["leaf"]'::jsonb, 'severity', '1', 'photo_spot', photos), 30, gen_random_uuid());
  ASSERT r->>'error' = 'problem_already_reported' AND r->>'problem_type' = 'thrips', 'refused: ' || r::text;
  ASSERT NOT EXISTS (SELECT 1 FROM public.problem_cases WHERE tree_id = 'ZQ1-1' AND problem_type_id = 'leaf_spot'),
    'leaf_spot rolled back';
  ASSERT pg_temp.live_cases() = 2, 'nothing added';

  -- A single string (older clients) still works through the wrapper.
  r := pg_temp.report('{"problem_type":"leaf_spot","location":["leaf"],"severity":"1","photo_spot":"x"}', 40, gen_random_uuid());
  ASSERT r->>'error' IS NULL AND r->>'case_id' IS NOT NULL, 'single string report: ' || r;
  ASSERT pg_temp.report('{"problem_type":[],"severity":"1"}', 50, gen_random_uuid())->>'error' = 'invalid_problem_type', 'empty list refused';

  -- Voiding one problem's report leaves the other problem's case alone.
  ASSERT pg_temp.void((SELECT report_log_id FROM public.problem_cases WHERE tree_id = 'ZQ1-1' AND problem_type_id = 'thrips'))->>'error' IS NULL, 'void thrips report';
  ASSERT (SELECT status FROM public.problem_cases WHERE tree_id = 'ZQ1-1' AND problem_type_id = 'root_rot') = 'open', 'root rot still open';
END $$;
