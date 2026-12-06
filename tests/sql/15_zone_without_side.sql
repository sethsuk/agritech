-- A zone without sides (028): zone D's trees ("D1-1") are stored with side = '' and may have
-- no planted date. Logging, the zone watering to-do and the dashboard all work for them.
DO $$
DECLARE r jsonb; snap jsonb;
BEGIN
  INSERT INTO public.trees (tree_id, qr_code, lat, long, zone, side, row_num, position, planted_date, variety)
  VALUES ('Y1-1', 'QR_Y1-1_v1', 18.75, 98.95, 'Y', '', 1, 1, NULL, 'Unspecified');

  BEGIN
    INSERT INTO public.trees (tree_id, qr_code, lat, long, zone, side, row_num, position, variety)
    VALUES ('YX1-2', 'QR_YX1-2_v1', 18.75, 98.95, 'Y', 'X', 1, 2, 'Unspecified');
    ASSERT FALSE, 'side X should be refused';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  r := public.submit_task_log(jsonb_build_object(
    'tree_id', 'Y1-1', 'task_def_id', 'soil_acidity_check_v1', 'task_type', 'soil_acidity_check',
    'worker_id', pg_temp.worker(), 'submitted_at', now(), 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'QR_Y1-1_v1', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"ph":6,"moisture_pct":40}'::jsonb));
  ASSERT r->>'error' IS NULL, 'log on a side-less tree: ' || r::text;

  ASSERT EXISTS (SELECT 1 FROM public.zone_todos WHERE zone = 'Y' AND side = '' AND todo_key LIKE 'zone:Y::watering:%'),
    'zone watering to-do for a side-less zone';
  INSERT INTO public.zone_routine_logs (zone, side, routine, day, worker_id)
  VALUES ('Y', '', 'watering', (now() AT TIME ZONE 'Asia/Bangkok')::date, pg_temp.worker());
  ASSERT (SELECT done FROM public.zone_todos WHERE zone = 'Y' AND side = ''), 'watering done';

  snap := public.dashboard_snapshot(3);
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(snap->'zones') z WHERE z->>'zone' = 'Y' AND z->>'side' = ''),
    'dashboard lists the zone';
END $$;
