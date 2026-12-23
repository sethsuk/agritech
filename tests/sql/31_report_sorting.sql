-- Sorting a worker's report (042): one report → several problems, all or nothing; a
-- problem already live on the tree gets the report linked (and its severity raised if the
-- supervisor says worse); "no problem found"; the inbox and the report's alert follow it.
-- Replaces 029's multi-problem report and 035's repeat reports.

CREATE FUNCTION pg_temp.rep(form jsonb, secs int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report',
    'worker_id', pg_temp.worker(), 'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;
CREATE FUNCTION pg_temp.mgr() RETURNS uuid LANGUAGE sql AS
$$ SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1 $$;
CREATE FUNCTION pg_temp.live(t text) RETURNS uuid LANGUAGE sql AS
$$ SELECT case_id FROM public.problem_cases WHERE tree_id = 'ZQ1-1' AND problem_type_id = t AND status IN ('open','ready_to_close') $$;
CREATE FUNCTION pg_temp.inbox(l uuid) RETURNS boolean LANGUAGE sql AS
$$ SELECT EXISTS (SELECT 1 FROM public.problem_report_inbox WHERE log_id = l) $$;

DO $$
DECLARE
  photos jsonb := '["https://x/a.jpg","https://x/b.jpg","https://x/c.jpg","https://x/d.jpg","https://x/e.jpg"]';
  r1 jsonb; r2 jsonb; r3 jsonb; s jsonb; root uuid; thrips uuid;
BEGIN
  -- Several photos, severity 3 → a tier-1 alert, one log, no case.
  r1 := pg_temp.rep(jsonb_build_object('severity', '3', 'photo_spot', photos), 10);
  ASSERT r1->>'error' IS NULL AND r1->>'case_id' IS NULL, 'report: ' || r1;
  ASSERT pg_temp.inbox((r1->>'log_id')::uuid), 'waiting';
  ASSERT (SELECT tier::text FROM public.alerts WHERE triggered_by_log_id = (r1->>'log_id')::uuid AND subtype = 'problem_reported') = 'tier_1',
    'severity 3 → tier 1';

  -- All or nothing: a bad second row saves neither, and the report keeps waiting.
  s := public.sort_problem_report((r1->>'log_id')::uuid, pg_temp.mgr(),
         '[{"problem_type":"root_rot","severity":3},{"problem_type":"nope","severity":2}]', NULL, now() + interval '11 seconds');
  ASSERT s->>'error' = 'invalid_problem_type', 'refused: ' || s;
  ASSERT pg_temp.live('root_rot') IS NULL, 'root rot rolled back';
  ASSERT pg_temp.inbox((r1->>'log_id')::uuid), 'still waiting';
  -- The same problem twice is a mistake.
  ASSERT public.sort_problem_report((r1->>'log_id')::uuid, pg_temp.mgr(),
         '[{"problem_type":"thrips","severity":1},{"problem_type":"thrips","severity":2}]')->>'error' = 'bad_request', 'duplicate row';

  -- One report → two problems (one thing seen, two causes).
  s := public.sort_problem_report((r1->>'log_id')::uuid, pg_temp.mgr(),
         '[{"problem_type":"root_rot","severity":3},{"problem_type":"thrips","severity":1}]', 'root rot + thrips', now() + interval '12 seconds');
  ASSERT s->>'error' IS NULL AND jsonb_array_length(s->'case_ids') = 2, 'two cases: ' || s;
  root := pg_temp.live('root_rot'); thrips := pg_temp.live('thrips');
  ASSERT root IS NOT NULL AND thrips IS NOT NULL, 'both live';
  ASSERT (SELECT severity FROM public.problem_case_state WHERE case_id = root) = 3
     AND (SELECT severity FROM public.problem_case_state WHERE case_id = thrips) = 1, 'each its own severity';
  ASSERT (SELECT count(*) FROM public.problem_case_reports WHERE report_log_id = (r1->>'log_id')::uuid) = 2, 'report linked to both';
  ASSERT EXISTS (SELECT 1 FROM public.case_todos WHERE case_id = root) AND EXISTS (SELECT 1 FROM public.case_todos WHERE case_id = thrips),
    'both plans have to-dos';
  ASSERT (SELECT outcome FROM public.problem_report_reviews WHERE report_log_id = (r1->>'log_id')::uuid) = 'cases', 'review recorded';
  ASSERT (SELECT status::text FROM public.alerts WHERE triggered_by_log_id = (r1->>'log_id')::uuid AND subtype = 'problem_reported') = 'resolved',
    'alert resolved';

  -- A second report of a problem that is already live: linked, severity raised only if worse.
  r2 := pg_temp.rep('{"severity":"2","photo_spot":["https://x/f.jpg"]}', 20);
  s := public.sort_problem_report((r2->>'log_id')::uuid, pg_temp.mgr(), '[{"problem_type":"thrips","severity":2}]', NULL, now() + interval '21 seconds');
  ASSERT s->>'error' IS NULL AND (s->'case_ids'->>0)::uuid = thrips, 'joined the live case: ' || s;
  ASSERT (SELECT count(*) FROM public.problem_cases WHERE tree_id = 'ZQ1-1' AND problem_type_id = 'thrips') = 1, 'no second thrips case';
  ASSERT (SELECT severity FROM public.problem_case_state WHERE case_id = thrips) = 2, 'raised to 2';
  r3 := pg_temp.rep('{"severity":"1","photo_spot":["https://x/g.jpg"]}', 30);
  ASSERT public.sort_problem_report((r3->>'log_id')::uuid, pg_temp.mgr(), '[{"problem_type":"root_rot","severity":1}]', NULL,
         now() + interval '31 seconds')->>'error' IS NULL, 'joined root rot';
  ASSERT (SELECT severity FROM public.problem_case_state WHERE case_id = root) = 3, 'a lower opinion doesn''t lower it';

  -- "No problem found": reviewed, no case, the alert resolved.
  r3 := pg_temp.rep('{"severity":"1","photo_spot":["https://x/h.jpg"]}', 40);
  s := public.sort_problem_report((r3->>'log_id')::uuid, pg_temp.mgr(), '[]', 'just dust');
  ASSERT s->>'error' IS NULL AND jsonb_array_length(s->'case_ids') = 0, 'no problem: ' || s;
  ASSERT (SELECT outcome FROM public.problem_report_reviews WHERE report_log_id = (r3->>'log_id')::uuid) = 'no_problem', 'no_problem recorded';
  ASSERT NOT pg_temp.inbox((r3->>'log_id')::uuid), 'left the inbox';
  ASSERT (SELECT status::text FROM public.alerts WHERE triggered_by_log_id = (r3->>'log_id')::uuid AND subtype = 'problem_reported') = 'resolved',
    'alert resolved (no problem)';

  -- A voided report can't be sorted; the old wrapper (029) now just passes through.
  r3 := pg_temp.rep('{"severity":"1","photo_spot":["https://x/i.jpg"]}', 50);
  PERFORM pg_temp.void((r3->>'log_id')::uuid);
  ASSERT public.sort_problem_report((r3->>'log_id')::uuid, pg_temp.mgr(), '[]')->>'error' = 'not_found', 'voided report';
  s := public.submit_problem_report(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report', 'worker_id', pg_temp.worker(),
    'submitted_at', now() + interval '60 seconds', 'form_opened_at', now(), 'qr_scanned_at', now(), 'qr_value', 'x',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', '{"problem_type":["thrips","leaf_spot"],"severity":"1","photo_spot":["x"]}'::jsonb));
  ASSERT s->>'error' IS NULL AND jsonb_array_length(s->'log_ids') = 1 AND s->>'case_id' IS NULL, 'old wrapper: ' || s;
  ASSERT pg_temp.live('leaf_spot') IS NULL, 'an old client can''t diagnose';
END $$;
