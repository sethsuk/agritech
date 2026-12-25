-- close_identified_report_alerts (046): a "new report" alert closes once its report is
-- identified — sorted, or a pre-042 report that opened its problem itself. A report still
-- waiting keeps its alert, and so does every other kind of alert.

DO $$
DECLARE
  mgr uuid := (SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1);
  waiting uuid; sorted uuid; old uuid; other uuid; c uuid; logs_before bigint; r jsonb;
BEGIN
  FOR i IN 1..3 LOOP
    r := public.submit_task_log(jsonb_build_object(
      'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report',
      'worker_id', pg_temp.worker(), 'submitted_at', now() + make_interval(secs => i), 'form_opened_at', now(),
      'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
      'form_data', '{"severity":"3","photo_spot":["https://x/a.jpg"]}'::jsonb));
    ASSERT r->>'error' IS NULL, 'report: ' || r;
    IF i = 1 THEN waiting := (r->>'log_id')::uuid; ELSIF i = 2 THEN sorted := (r->>'log_id')::uuid; ELSE old := (r->>'log_id')::uuid; END IF;
  END LOOP;

  r := public.sort_problem_report(sorted, mgr, '[{"problem_type":"thrips","severity":2}]', NULL, now() + interval '9 seconds');
  ASSERT r->>'error' IS NULL, 'sorted: ' || r;
  c := (r->'case_ids'->>0)::uuid;
  -- Reopened by hand afterwards, as happened on the farm.
  UPDATE public.alerts SET status = 'open', resolution_action_taken = NULL, resolution_resolved_at = NULL, resolution_resolved_by = NULL
  WHERE triggered_by_log_id = sorted;
  -- A pre-042 report: it carries its case and was never sorted.
  UPDATE public.task_logs SET case_id = c WHERE log_id = old;
  -- Another kind of alert on an identified report's log stays open.
  INSERT INTO public.alerts (tier, category, subtype, tree_id, triggered_by_log_id)
  VALUES ('tier_2', 'farm_health', 'problem_worsening', 'ZQ1-1', old) RETURNING alert_id INTO other;
  SELECT count(*) INTO logs_before FROM public.task_logs;

  ASSERT public.close_identified_report_alerts() >= 2, 'closed both';
  ASSERT (SELECT array_agg(DISTINCT status::text || '/' || resolution_action_taken) FROM public.alerts
          WHERE triggered_by_log_id IN (sorted, old) AND subtype = 'problem_reported') = ARRAY['resolved/report_sorted'], 'both resolved';
  ASSERT (SELECT status::text FROM public.alerts WHERE triggered_by_log_id = waiting) = 'open', 'a waiting report keeps its alert';
  ASSERT (SELECT status::text FROM public.alerts WHERE alert_id = other) = 'open', 'other alerts untouched';
  ASSERT (SELECT status FROM public.problem_cases WHERE case_id = c) = 'open', 'the problem stays open';
  ASSERT (SELECT count(*) FROM public.task_logs) = logs_before, 'no record touched';
  ASSERT public.close_identified_report_alerts() = 0, 'a second run finds nothing';
END $$;
