-- Presence alerts: a wrong QR is urgent (tier 1); a GPS fix outside the farm fence alone
-- is "needs review" (tier 2) — phone GPS is too coarse to be urgent evidence.
-- The worker's GPS accuracy is stored with the log.
CREATE FUNCTION pg_temp.flagged(flags jsonb, secs int) RETURNS uuid LANGUAGE sql AS $$
  SELECT (public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'watering_v1', 'task_type', 'watering',
    'worker_id', pg_temp.worker(), 'submitted_at', now() + make_interval(secs => secs),
    'form_opened_at', now(), 'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'gps_lat', 18.75, 'gps_long', 98.95, 'gps_delta_meters', 40, 'gps_accuracy_m', 12.5,
    'validation_status', 'flagged', 'validation_flags', flags,
    'form_data', '{"duration_minutes":10}'::jsonb))->>'log_id')::uuid
$$;

DO $$
DECLARE far uuid; wrong uuid; far_and_wrong uuid;
BEGIN
  far := pg_temp.flagged('["gps_off_farm"]', 1);
  wrong := pg_temp.flagged('["qr_mismatch"]', 2);
  far_and_wrong := pg_temp.flagged('["gps_off_farm","qr_mismatch"]', 3);

  ASSERT (SELECT tier FROM public.alerts WHERE triggered_by_log_id = far) = 'tier_2', 'off the farm alone → tier 2';
  ASSERT (SELECT tier FROM public.alerts WHERE triggered_by_log_id = wrong) = 'tier_1', 'wrong QR → tier 1';
  ASSERT (SELECT tier::text || ':' || subtype FROM public.alerts WHERE triggered_by_log_id = far_and_wrong) = 'tier_1:qr_mismatch',
    'both → one urgent QR-mismatch alert';
  ASSERT (SELECT gps_accuracy_m FROM public.task_logs WHERE log_id = far) = 12.5, 'GPS accuracy stored';
END $$;
