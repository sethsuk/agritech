-- One form for all of a tree's due treatments (045): one ordinary treat log per problem, all or
-- nothing, safe to retry, and never a second record of a step someone already treated.

CREATE FUNCTION pg_temp.treat_all(items jsonb, sub uuid, secs int DEFAULT 60) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_tree_treatments(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'worker_id', pg_temp.worker(), 'submission_id', sub,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', '', 'treatments', items))
$$;
CREATE FUNCTION pg_temp.item(c uuid, step text, product text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('case_id', c, 'step_id', step, 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', jsonb_strip_nulls(jsonb_build_object('doers', jsonb_build_array(pg_temp.worker()), 'photo_mix', 'https://x/mix.jpg',
      'product', CASE WHEN product IS NOT NULL THEN jsonb_build_array(product) END)))
$$;
CREATE FUNCTION pg_temp.treats() RETURNS int LANGUAGE sql AS
$$ SELECT count(*)::int FROM public.task_logs WHERE tree_id = 'ZQ1-1' AND task_type = 'problem_treat' $$;

DO $$
DECLARE
  spot uuid; pink uuid; r jsonb; again jsonb; sub uuid := gen_random_uuid(); jobs0 int; jobs1 int;
BEGIN
  spot := (pg_temp.report_case('{"problem_type":"leaf_spot","severity":"2","photo_spot":["x"]}', 0)->>'case_id')::uuid;
  pink := (pg_temp.report_case('{"problem_type":"pink_disease","severity":"2","photo_spot":["x"]}', 1)->>'case_id')::uuid;
  jobs0 := COALESCE((SELECT jobs_total FROM public.worker_jobs WHERE worker_id = pg_temp.worker()), 0);

  -- All or nothing: a wrong step in the second treatment saves neither, and says which one.
  r := pg_temp.treat_all(jsonb_build_array(pg_temp.item(spot, 'leaf_spot_d0', 'R44'), pg_temp.item(pink, 'leaf_spot_d0')), sub);
  ASSERT r->>'error' = 'invalid_step' AND r->>'case_id' = pink::text, 'names the refused one: ' || r;
  ASSERT pg_temp.treats() = 0, 'nothing saved';
  ASSERT pg_temp.treat_all(jsonb_build_array(pg_temp.item(spot, NULL)), sub)->>'error' = 'invalid_step', 'a plan step is required';
  ASSERT pg_temp.treat_all('[]', sub)->>'error' = 'bad_request', 'nothing ticked is refused';
  ASSERT pg_temp.treat_all(jsonb_build_array(pg_temp.item(gen_random_uuid(), 'leaf_spot_d0')), sub)->>'error' = 'case_not_open', 'unknown case';

  -- Both problems treated by one form: one log each, on its own case and step, own product.
  r := pg_temp.treat_all(jsonb_build_array(pg_temp.item(spot, 'leaf_spot_d0', 'R44'), pg_temp.item(pink, 'pink_disease_d0')), sub);
  ASSERT r->>'error' IS NULL AND jsonb_array_length(r->'log_ids') = 2 AND NOT (r->>'duplicate')::boolean, 'saved: ' || r;
  ASSERT (SELECT bool_and(done) FROM public.case_todos WHERE step_id IN ('leaf_spot_d0', 'pink_disease_d0') AND case_id IN (spot, pink)), 'both done';
  ASSERT (SELECT form_data->'product'->>0 FROM public.task_logs WHERE case_id = spot AND task_type = 'problem_treat') = 'R44', 'product kept';
  ASSERT NOT (SELECT form_data ? 'product' FROM public.task_logs WHERE case_id = pink AND task_type = 'problem_treat'), 'hands-on step: none';
  jobs1 := (SELECT jobs_total FROM public.worker_jobs WHERE worker_id = pg_temp.worker());
  ASSERT jobs1 = jobs0 + 2, 'a job per treatment, as with one form each';

  -- The same form sent again (lost response) returns the same logs.
  again := pg_temp.treat_all(jsonb_build_array(pg_temp.item(spot, 'leaf_spot_d0', 'R44'), pg_temp.item(pink, 'pink_disease_d0')), sub, 70);
  ASSERT again->'log_ids' = r->'log_ids' AND (again->>'duplicate')::boolean AND pg_temp.treats() = 2, 'idempotent: ' || again;

  -- A second person's form for a step already treated is refused, not recorded twice.
  again := pg_temp.treat_all(jsonb_build_array(pg_temp.item(spot, 'leaf_spot_d0', 'R44')), gen_random_uuid(), 80);
  ASSERT again->>'error' = 'step_already_done' AND again->>'case_id' = spot::text AND pg_temp.treats() = 2, 'no second record: ' || again;

  -- Each is an ordinary log: voiding one brings back only its own to-do.
  ASSERT pg_temp.void((r->'log_ids'->>0)::uuid)->>'error' IS NULL, 'void one';
  ASSERT NOT (SELECT done FROM public.case_todos WHERE case_id = spot AND step_id = 'leaf_spot_d0'), 'due again';
  ASSERT (SELECT done FROM public.case_todos WHERE case_id = pink AND step_id = 'pink_disease_d0'), 'the other stands';
END $$;
