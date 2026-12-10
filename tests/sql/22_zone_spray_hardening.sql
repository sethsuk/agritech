-- Zone spray hardening (034, review #4): a retry answers with the real counts; a treatment log
-- never stores an amount its own form would refuse (so it stays correctable); undo has an index.

DO $$
DECLARE
  rep jsonb; c uuid; r jsonb; again jsonb; sub uuid := gen_random_uuid(); lg uuid; fix jsonb;
BEGIN
  rep := public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report',
    'worker_id', pg_temp.worker(), 'submitted_at', now(), 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'QR_ZQ1-1_v1', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"problem_type":"leaf_spot","location":["leaf"],"severity":"1","photo_spot":"x"}'::jsonb));
  c := (rep->>'case_id')::uuid;

  r := public.log_zone_spray(jsonb_build_object(
    'zone', 'Z', 'side', 'L', 'row_from', 1, 'row_to', 1, 'problem_type_id', 'leaf_spot',
    'products', '["R44"]'::jsonb, 'amount', 20000, 'unit', 'cc', 'photo_urls', '["https://x/mix.jpg"]'::jsonb,
    'worker_id', pg_temp.worker(), 'sprayed_at', now() + interval '30 seconds', 'submission_id', sub));
  ASSERT (r->>'treated')::int = 1, 'treated: ' || r::text;

  -- The retry: same spray, same counts (it used to say 0 trees, 0 treated).
  again := public.log_zone_spray(jsonb_build_object(
    'zone', 'Z', 'side', 'L', 'row_from', 1, 'row_to', 1, 'problem_type_id', 'leaf_spot',
    'products', '["R44"]'::jsonb, 'amount', 20000, 'unit', 'cc', 'photo_urls', '["https://x/mix.jpg"]'::jsonb,
    'worker_id', pg_temp.worker(), 'sprayed_at', now() + interval '30 seconds', 'submission_id', sub));
  ASSERT (again->>'duplicate')::boolean AND again->>'spray_id' = r->>'spray_id'
         AND again->>'trees' = r->>'trees' AND again->>'treated' = r->>'treated', 'retry counts: ' || again::text;

  -- 20000 cc stays on the spray but not on the treatment log (its form's max is 10000).
  ASSERT (SELECT amount FROM public.zone_sprays WHERE spray_id = (r->>'spray_id')::uuid) = 20000, 'spray keeps amount';
  SELECT log_id INTO lg FROM public.task_logs WHERE zone_spray_id = (r->>'spray_id')::uuid;
  ASSERT NOT (SELECT form_data ? 'amount' FROM public.task_logs WHERE log_id = lg), 'over-max amount left off the log';
END $$;

DO $$
BEGIN
  ASSERT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_task_logs_zone_spray'), 'undo index';
END $$;
