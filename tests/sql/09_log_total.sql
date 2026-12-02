-- log_total (the Logs page's count) agrees with counting the live records themselves.
DO $$
DECLARE a uuid; b uuid;
BEGIN
  a := (pg_temp.submit('watering_v1', 'watering', '{"duration_minutes":10}', 1)->>'log_id')::uuid;
  b := (pg_temp.submit('watering_v1', 'watering', '{"duration_minutes":15}', 2)->>'log_id')::uuid;
  PERFORM pg_temp.submit('pest_inspection_v1', 'pest_inspection', '{"severity":"mild"}', 3);
  PERFORM pg_temp.correct(a, '{"duration_minutes":20}');
  PERFORM pg_temp.void(b);

  ASSERT public.log_total(NULL, 'Z', 'L', NULL, NULL, NULL)
       = (SELECT count(*) FROM public.effective_task_logs WHERE zone = 'Z' AND side = 'L'),
    'log_total matches effective_task_logs for the zone';
  ASSERT public.log_total(NULL, 'Z', 'L', 'watering', pg_temp.worker(), NULL)
       = (SELECT count(*) FROM public.effective_task_logs
          WHERE zone = 'Z' AND side = 'L' AND task_type = 'watering' AND worker_id = pg_temp.worker()),
    'log_total matches with task + worker filters';
END $$;
