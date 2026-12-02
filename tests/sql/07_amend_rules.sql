-- Who may correct/void, and voids don't erase evidence.
DO $$
DECLARE
  w uuid := pg_temp.worker();
  mgr uuid := (SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1);
  old_log uuid;
  today_log uuid;
  r jsonb;
BEGIN
  -- Yesterday's record: the worker can't change it any more; a manager can.
  old_log := (pg_temp.submit('watering_v1', 'watering', '{"duration_minutes":10}', -86400)->>'log_id')::uuid;
  r := pg_temp.correct(old_log, '{"duration_minutes":15}');
  ASSERT r->>'error' = 'correction_window_closed', 'worker, yesterday: window closed, got ' || r;
  r := pg_temp.void(old_log);
  ASSERT r->>'error' = 'correction_window_closed', 'worker void, yesterday: window closed, got ' || r;

  r := public.correct_task_log(old_log, mgr, TRUE, '{"duration_minutes":15}', '{}', 'manager fix');
  ASSERT r ? 'log_id', 'manager can correct an old record, got ' || r;
  ASSERT (SELECT worker_id = w AND amended_by = mgr FROM public.task_logs WHERE log_id = (r->>'log_id')::uuid),
    'correction stays the worker''s record, amended_by = manager';
  ASSERT (SELECT (form_data->>'duration_minutes')::int FROM public.effective_task_logs WHERE log_id = old_log) = 15,
    'manager correction applied';

  -- Today's record: the worker can still fix it themself.
  today_log := (pg_temp.submit('watering_v1', 'watering', '{"duration_minutes":10}', 1)->>'log_id')::uuid;
  r := pg_temp.correct(today_log, '{"duration_minutes":12}');
  ASSERT r ? 'log_id', 'worker can correct today''s record, got ' || r;
  ASSERT (SELECT amended_by FROM public.task_logs WHERE log_id = (r->>'log_id')::uuid) = w, 'amended_by = worker';

  -- A different worker's record is still forbidden without staff rights.
  r := public.void_task_log(today_log, mgr, FALSE, 'not mine');
  ASSERT r->>'error' = 'forbidden', 'non-staff, not owner: forbidden, got ' || r;
END $$;

-- Voiding a severe-pest report keeps its tier-1 alert open; a tier-2 one is dismissed.
DO $$
DECLARE severe uuid; moderate uuid;
BEGIN
  severe := (pg_temp.submit('pest_inspection_v1', 'pest_inspection', '{"severity":"severe"}', 1)->>'log_id')::uuid;
  moderate := (pg_temp.submit('pest_inspection_v1', 'pest_inspection', '{"severity":"moderate"}', 2)->>'log_id')::uuid;
  PERFORM pg_temp.void(severe);
  PERFORM pg_temp.void(moderate);
  ASSERT (SELECT status FROM public.alerts WHERE triggered_by_log_id = severe) = 'open', 'tier-1 alert kept open';
  ASSERT (SELECT status FROM public.alerts WHERE triggered_by_log_id = moderate) = 'dismissed', 'tier-2 alert dismissed';
END $$;

-- A flagged record the worker voids still counts against them in worker_stats.
DO $$
DECLARE
  w uuid := pg_temp.worker();
  before_flagged int; before_total int;
  id uuid;
BEGIN
  SELECT logs_flagged, logs_total INTO before_flagged, before_total FROM public.worker_stats WHERE worker_id = w;
  id := (public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'watering_v1', 'task_type', 'watering', 'worker_id', w,
    'submitted_at', now() + interval '3 seconds', 'form_opened_at', now(), 'qr_scanned_at', now(),
    'qr_value', 'ZQ1-1', 'validation_status', 'flagged', 'validation_flags', '["manual_entry"]'::jsonb,
    'form_data', '{"duration_minutes":10}'::jsonb))->>'log_id')::uuid;
  ASSERT (SELECT logs_flagged FROM public.worker_stats WHERE worker_id = w) = before_flagged + 1, 'flagged counted';
  PERFORM pg_temp.void(id);
  ASSERT (SELECT logs_flagged FROM public.worker_stats WHERE worker_id = w) = before_flagged + 1,
    'voiding a flagged record does not lower the flagged count';
  ASSERT (SELECT logs_total FROM public.worker_stats WHERE worker_id = w) = before_total + 1,
    'and it stays in the total';
END $$;
