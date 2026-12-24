-- Who did the work (042): a treatment/check names everyone in form_data.doers; each named
-- person gets one job (worker_jobs); a correction moves the credit, a void removes it; an
-- unknown or inactive doer is refused. Record counts (rollups) still credit the recorder.

CREATE FUNCTION pg_temp.w(n int) RETURNS uuid LANGUAGE sql AS
$$ SELECT w.worker_id FROM public.workers w JOIN public.users u ON u.id = w.worker_id
   WHERE w.active AND u.role = 'worker' ORDER BY w.created_at OFFSET n LIMIT 1 $$;
CREATE FUNCTION pg_temp.jobs(w uuid) RETURNS int LANGUAGE sql AS
$$ SELECT COALESCE((SELECT jobs_total FROM public.worker_jobs WHERE worker_id = w), 0) $$;
CREATE FUNCTION pg_temp.treat(c uuid, form jsonb, secs int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_treat_v1', 'task_type', 'problem_treat',
    'worker_id', pg_temp.staff(), 'case_id', c, 'step_id', NULL,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;

DO $$
DECLARE
  a uuid := pg_temp.w(0); b uuid := pg_temp.w(1); sup uuid := pg_temp.staff();
  c uuid; r jsonb; ja int; jb int; js int; recorder_logs int;
BEGIN
  ASSERT a IS NOT NULL AND b IS NOT NULL AND a <> b, 'needs two active workers';
  c := (pg_temp.report_case('{"problem_type":"leaf_spot","severity":"1","photo_spot":["x"]}', 10)->>'case_id')::uuid;
  ASSERT c IS NOT NULL, 'case';
  ja := pg_temp.jobs(a); jb := pg_temp.jobs(b); js := pg_temp.jobs(sup);
  SELECT COALESCE(SUM(n), 0) INTO recorder_logs FROM public.daily_log_counts WHERE worker_id = sup AND task_type = 'problem_treat';

  -- The supervisor records a treatment done by A and B (not themselves).
  r := pg_temp.treat(c, jsonb_build_object('product', 'none', 'photo_mix', 'x', 'doers', jsonb_build_array(a, b)), 20);
  ASSERT r->>'error' IS NULL, 'treat: ' || r;
  ASSERT pg_temp.jobs(a) = ja + 1 AND pg_temp.jobs(b) = jb + 1, 'A and B each get a job';
  ASSERT pg_temp.jobs(sup) = js, 'the recorder gets none unless ticked';
  ASSERT (SELECT SUM(n) FROM public.daily_log_counts WHERE worker_id = sup AND task_type = 'problem_treat') = recorder_logs + 1,
    'the record still counts for whoever entered it';

  -- A correction that swaps B for the supervisor moves B's job.
  ASSERT public.correct_task_log((r->>'log_id')::uuid, sup, TRUE,
           jsonb_build_object('product', 'none', 'photo_mix', 'x', 'doers', jsonb_build_array(a, sup)), '{}', 'sql test')->>'error' IS NULL,
    'correct doers';
  ASSERT pg_temp.jobs(b) = jb AND pg_temp.jobs(sup) = js + 1 AND pg_temp.jobs(a) = ja + 1, 'credit moved';

  -- No doers named (zone-spray treatments, old logs) → the recorder.
  PERFORM pg_temp.treat(c, '{"product":"none","photo_mix":"x"}', 30);
  ASSERT pg_temp.jobs(sup) = js + 2, 'no list = the recorder';

  -- A void takes the jobs back.
  ASSERT public.void_task_log((r->>'log_id')::uuid, sup, TRUE, 'sql test')->>'error' IS NULL, 'void';
  ASSERT pg_temp.jobs(a) = ja AND pg_temp.jobs(sup) = js + 1, 'void removes the credit';

  -- Bad lists are refused.
  ASSERT pg_temp.treat(c, '{"product":"none","photo_mix":"x","doers":[]}', 40)->>'error' = 'invalid_doer', 'empty list';
  ASSERT pg_temp.treat(c, '{"product":"none","photo_mix":"x","doers":["not-a-uuid"]}', 40)->>'error' = 'invalid_doer', 'garbage';
  ASSERT pg_temp.treat(c, jsonb_build_object('product', 'none', 'photo_mix', 'x', 'doers', jsonb_build_array(gen_random_uuid())), 40)->>'error'
         = 'invalid_doer', 'unknown person';
END $$;

-- The rollups stayed exact.
DO $$
DECLARE before jsonb; after jsonb;
BEGIN
  SELECT jsonb_agg(to_jsonb(d) ORDER BY day, zone, side, task_type, worker_id, validation_status) INTO before
  FROM public.daily_log_counts d WHERE n <> 0;
  PERFORM public.rollup_rebuild();
  SELECT jsonb_agg(to_jsonb(d) ORDER BY day, zone, side, task_type, worker_id, validation_status) INTO after
  FROM public.daily_log_counts d WHERE n <> 0;
  ASSERT before = after, 'rollups drifted from a rebuild';
END $$;
