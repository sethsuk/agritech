-- Loaded before every SQL test, inside the same rolled-back transaction.
-- Fixtures: a throwaway tree 'ZQ1-1' and helpers to submit/correct/void logs at
-- controlled times (now() is frozen inside a transaction, so tests pass explicit offsets).

INSERT INTO public.trees (tree_id, qr_code, lat, long, zone, side, row_num, position, planted_date, variety)
VALUES ('ZQ1-1', 'QR_ZQ1-1_v1', 18.75, 98.95, 'Z', 'L', 1, 1, '2020-01-01', 'Monthong');

-- An ordinary worker (role `worker`): since 027 every staff account has a workers row too, and
-- which row is oldest depends on the order the accounts were seeded (the owner, on a fresh DB).
CREATE FUNCTION pg_temp.worker() RETURNS uuid LANGUAGE sql AS
$$ SELECT w.worker_id FROM public.workers w JOIN public.users u ON u.id = w.worker_id
   WHERE u.role = 'worker' ORDER BY w.created_at LIMIT 1 $$;

-- Submit a log on ZQ1-1 `secs` seconds after the transaction's now().
CREATE FUNCTION pg_temp.submit(task_def text, task_type text, form jsonb, secs int, submission uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.submit_task_log(jsonb_build_object(
    'tree_id', 'ZQ1-1', 'task_def_id', task_def, 'task_type', task_type,
    'worker_id', pg_temp.worker(), 'submission_id', submission,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', 'QR_ZQ1-1_v1',
    'validation_status', 'passed', 'validation_flags', '[]'::jsonb, 'form_data', form))
$$;

CREATE FUNCTION pg_temp.correct(log_id uuid, form jsonb) RETURNS jsonb LANGUAGE sql AS
$$ SELECT public.correct_task_log(log_id, pg_temp.worker(), FALSE, form, '{}', 'sql test') $$;

CREATE FUNCTION pg_temp.void(log_id uuid) RETURNS jsonb LANGUAGE sql AS
$$ SELECT public.void_task_log(log_id, pg_temp.worker(), FALSE, 'sql test') $$;

CREATE FUNCTION pg_temp.set_row(set_id uuid) RETURNS public.set_state LANGUAGE sql AS
$$ SELECT * FROM public.set_state WHERE set_state.set_id = set_row.set_id $$;

CREATE FUNCTION pg_temp.open_alerts(subtype text) RETURNS int LANGUAGE sql AS
$$ SELECT count(*)::int FROM public.alerts WHERE tree_id = 'ZQ1-1' AND alerts.subtype = open_alerts.subtype AND status IN ('open','reviewed') $$;

-- A ribbon group (041) on `tree`: records the season's first bloom first if the tree has no
-- open season, then ties one ribbon colour with `n` fruit, `secs` after now(). Returns the
-- ribbon submit's result ({log_id, set_id, …} or {error}). Replaces the old bloom-with-colour.
CREATE FUNCTION pg_temp.group_on(tree text, color text, n int, secs int, who uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE w uuid := COALESCE(who, pg_temp.worker());
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.open_seasons WHERE tree_id = tree) THEN
    PERFORM public.submit_task_log(jsonb_build_object(
      'tree_id', tree, 'task_def_id', 'bloom_log_v1', 'task_type', 'bloom_log', 'worker_id', w,
      'submitted_at', now() + make_interval(secs => secs) - interval '1 second', 'form_opened_at', now(),
      'qr_scanned_at', now(), 'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
      'form_data', '{}'::jsonb));
  END IF;
  RETURN public.submit_task_log(jsonb_build_object(
    'tree_id', tree, 'task_def_id', 'ribbon_tag_v1', 'task_type', 'ribbon_tag', 'worker_id', w,
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', jsonb_build_object('ribbon_counts', jsonb_build_object(color, n))));
END $$;

-- A problem report on `tree` at `secs`, then (042) sorted by a supervisor into the form's
-- problem_type (if any) at the same moment — the old "a report opens a case" in one call.
-- Returns the report's submit result plus case_id, or the first {error}.
CREATE FUNCTION pg_temp.staff() RETURNS uuid LANGUAGE sql AS
$$ SELECT id FROM public.users WHERE role IN ('manager', 'owner') ORDER BY created_at LIMIT 1 $$;

CREATE FUNCTION pg_temp.report_case(form jsonb, secs int, tree text DEFAULT 'ZQ1-1', who uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb; s jsonb;
BEGIN
  r := public.submit_task_log(jsonb_build_object(
    'tree_id', tree, 'task_def_id', 'problem_report_v1', 'task_type', 'problem_report',
    'worker_id', COALESCE(who, pg_temp.worker()),
    'submitted_at', now() + make_interval(secs => secs), 'form_opened_at', now(),
    'qr_scanned_at', now(), 'qr_value', '', 'validation_status', 'passed', 'validation_flags', '[]'::jsonb,
    'form_data', form - 'problem_type'));
  IF r ? 'error' OR NOT form ? 'problem_type' THEN RETURN r; END IF;
  s := public.sort_problem_report((r->>'log_id')::uuid, pg_temp.staff(),
         jsonb_build_array(jsonb_build_object('problem_type', form->>'problem_type', 'severity', COALESCE(form->>'severity', '2'))),
         NULL, now() + make_interval(secs => secs));
  IF s ? 'error' THEN RETURN s; END IF;
  RETURN r || jsonb_build_object('case_id', s->'case_ids'->0);
END $$;
