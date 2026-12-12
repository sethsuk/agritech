-- A problem reported again by another worker (035): added to the live case, not refused;
-- the same worker can't report it twice; an added report only raises severity, ticks off
-- nothing, and can always be voided.

CREATE FUNCTION pg_temp.w(n int) RETURNS uuid LANGUAGE sql AS
$$ SELECT worker_id FROM public.workers ORDER BY created_at OFFSET n LIMIT 1 $$;
CREATE FUNCTION pg_temp.rep(worker uuid, form jsonb, secs int, case_id uuid DEFAULT NULL, task text DEFAULT 'problem_report')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task || '_v1', 'task_type', task,
    'worker_id', worker, 'case_id', case_id,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;
CREATE FUNCTION pg_temp.status(c uuid) RETURNS text LANGUAGE sql AS
$$ SELECT status FROM public.problem_cases WHERE case_id = c $$;
CREATE FUNCTION pg_temp.sev(c uuid) RETURNS int LANGUAGE sql AS
$$ SELECT severity FROM public.problem_case_state WHERE case_id = c $$;

DO $$
DECLARE
  w1 uuid := pg_temp.w(0); w2 uuid := pg_temp.w(1); w3 uuid := pg_temp.w(2);
  r jsonb; first jsonb; added jsonb; c uuid; done_before int; m uuid;
BEGIN
  ASSERT w1 IS NOT NULL AND w2 IS NOT NULL AND w3 IS NOT NULL, 'needs three workers';

  first := pg_temp.rep(w1, '{"problem_type":"root_rot","location":["root"],"severity":"2","photo_spot":"a"}', 10);
  ASSERT first->>'error' IS NULL AND NOT (first->>'merged')::boolean, 'first report opens a case: ' || first::text;
  c := (first->>'case_id')::uuid;
  done_before := (SELECT count(*) FROM public.case_todos WHERE case_id = c AND done);

  -- Another worker, same problem, lower severity: added to the case; severity stays 2.
  added := pg_temp.rep(w2, '{"problem_type":"root_rot","location":["root"],"severity":"1","photo_spot":"b"}', 20);
  ASSERT added->>'error' IS NULL, 'second worker''s report accepted: ' || added::text;
  ASSERT (added->>'merged')::boolean AND (added->>'case_id')::uuid = c, 'added to the same case';
  ASSERT (SELECT count(*) FROM public.problem_cases WHERE tree_id = 'ZQ1-1') = 1, 'no second case';
  ASSERT (SELECT report_log_id FROM public.problem_cases WHERE case_id = c) = (first->>'log_id')::uuid, 'first report stays the case''s report';
  ASSERT pg_temp.sev(c) = 2, 'a lower second opinion doesn''t lower severity';
  ASSERT pg_temp.open_alerts('problem_worsening') = 0, 'no alert when severity doesn''t rise';
  ASSERT (SELECT count(*) FROM public.case_todos WHERE case_id = c AND done) = done_before, 'an added report ticks off nothing';
  ASSERT (SELECT report_count FROM public.problem_case_reporters WHERE case_id = c) = 2, 'two reports';
  ASSERT (SELECT reporter_ids @> ARRAY[w1, w2] FROM public.problem_case_reporters WHERE case_id = c), 'both reporters';

  -- Neither can report it again while it's live.
  r := pg_temp.rep(w1, '{"problem_type":"root_rot","location":["root"],"severity":"3","photo_spot":"c"}', 30);
  ASSERT r->>'error' = 'problem_already_reported' AND r->>'reported_at' IS NOT NULL, 'first reporter refused: ' || r::text;
  ASSERT pg_temp.rep(w2, '{"problem_type":"root_rot","location":["root"],"severity":"3","photo_spot":"c"}', 31)->>'error'
         = 'problem_already_reported', 'second reporter refused';

  -- A third worker sees it worse: severity rises, tier-1 "getting worse" alert.
  added := pg_temp.rep(w3, '{"problem_type":"root_rot","location":["root"],"severity":"3","photo_spot":"d"}', 40);
  ASSERT (added->>'merged')::boolean, 'third report added';
  ASSERT pg_temp.sev(c) = 3, 'a higher report raises severity';
  ASSERT (SELECT tier::text FROM public.alerts WHERE triggered_by_log_id = (added->>'log_id')::uuid
          AND subtype = 'problem_worsening' AND status = 'open') = 'tier_1', 'worsening alert, tier 1';
  ASSERT pg_temp.sev(c) = public.case_severity_at(c, 'infinity'), 'view = helper';

  -- Voiding the added report is allowed and takes its severity back out.
  r := public.void_task_log((added->>'log_id')::uuid, w3, FALSE, 'sql test'); -- by its own worker
  ASSERT r->>'error' IS NULL, 'added report can be voided: ' || r::text;
  ASSERT pg_temp.sev(c) = 2, 'severity back to 2';
  ASSERT pg_temp.status(c) = 'open', 'case still open';
  -- …and that worker may report it again.
  ASSERT (pg_temp.rep(w3, '{"problem_type":"root_rot","location":["root"],"severity":"3","photo_spot":"e"}', 50)->>'merged')::boolean,
    'voided report no longer blocks';

  -- A later check sets severity, even below an added report.
  r := pg_temp.rep(w1, '{"outcome":"better","severity":"1","photo_check":"f"}', 60, c, 'problem_check');
  ASSERT r->>'error' IS NULL, 'check: ' || r::text;
  ASSERT pg_temp.sev(c) = 1, 'a later check wins';

  -- The report that opened the case can't be voided while others are on it.
  ASSERT pg_temp.void((first->>'log_id')::uuid)->>'error' = 'case_has_activity', 'first report locked';

  -- A case a supervisor opened (no report): a worker's report is added to it; voiding that
  -- report leaves the case alone.
  m := (SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1);
  r := public.manager_open_case('ZQ1-1', 'thrips', 2, m);
  ASSERT r->>'error' IS NULL, 'manager open: ' || r::text;
  added := pg_temp.rep(w1, '{"problem_type":"thrips","location":["leaf"],"severity":"2","photo_spot":"g"}', 70);
  ASSERT (added->>'merged')::boolean AND (added->>'case_id')::uuid = (r->>'case_id')::uuid, 'added to the supervisor''s case';
  ASSERT (SELECT report_log_id FROM public.problem_cases WHERE case_id = (r->>'case_id')::uuid) IS NULL, 'still no first report';
  ASSERT pg_temp.void((added->>'log_id')::uuid)->>'error' IS NULL, 'void it';
  ASSERT pg_temp.status((r->>'case_id')::uuid) = 'open', 'supervisor''s case stays open';

  -- Several problems in one report: an open one is added, a new one opens its case.
  r := public.submit_problem_report(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report', 'worker_id', w2,
    'submitted_at', now() + interval '80 seconds', 'form_opened_at', now(), 'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"problem_type":["thrips","leaf_spot"],"location":["leaf"],"severity":"1","photo_spot":"h"}'::jsonb));
  ASSERT r->>'error' IS NULL, 'mixed report: ' || r::text;
  ASSERT r->'merged_types' = '["thrips"]'::jsonb, 'thrips added, leaf spot new: ' || r::text;
END $$;
