-- Write-side RPCs and the dashboard read model.
--
-- Every write that touches more than one row (a log plus its set, its alerts) goes
-- through one of these functions so it happens in a single transaction. Previously
-- submit-log inserted the log, responded, then ran the side effects fire-and-forget:
-- on serverless the function can be frozen right after the response, silently losing
-- the set/alert writes, and every one of those writes ignored its own error.
--
-- Fraud validation (GPS / QR / timing / bounds) stays in TypeScript (lib/validation) and
-- arrives here as validation_status + validation_flags. *Domain integrity* — a harvest
-- must target an open set on that tree, one open set per ribbon colour — is enforced
-- here, so it holds even with SKIP_VALIDATION=true.
--
-- Errors are returned as {"error": "<code>", ...}, never raised, so API routes can map
-- them to translated messages (lib/i18n/labels.ts errorMessage()).

CREATE OR REPLACE FUNCTION public.maturation_days(p_variety TEXT)
RETURNS INTEGER LANGUAGE sql IMMUTABLE AS $$
  -- Days from bloom to harvest. Farm-practice estimates; tune here.
  SELECT CASE lower(p_variety)
    WHEN 'monthong'   THEN 120
    WHEN 'kanyao'     THEN 125
    WHEN 'chanee'     THEN 105
    WHEN 'puangmanee' THEN 100
    ELSE 120
  END
$$;

-- ---------------------------------------------------------------------------------
-- sync_set — the ONLY writer of sets.closed_at / close_reason (besides a manager's
-- manual 'failed'). Idempotent: recomputes from set_state, so it is safe to call after
-- any log, correction or void that touches the set. A correction that lowers a harvest
-- reopens the set; reopening is skipped if a newer open set already uses that colour.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_set(p_set_id UUID)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  st RECORD;
  v_reason set_close_reason;
BEGIN
  SELECT * INTO st FROM public.set_state WHERE set_id = p_set_id;
  IF NOT FOUND OR st.close_reason = 'failed' THEN
    RETURN;
  END IF;

  v_reason := CASE
    WHEN st.bloom_flowers IS NULL                                  THEN 'bloom_voided'
    WHEN st.final_pick                                             THEN 'final_pick'
    WHEN st.harvest_count > 0 AND st.remaining <= 0                THEN 'harvested_out'
    WHEN st.harvest_count = 0 AND st.latest_fruit_count IS NOT NULL
         AND st.remaining <= 0                                     THEN 'all_dropped'
    ELSE NULL
  END::set_close_reason;

  IF v_reason IS NOT DISTINCT FROM st.close_reason THEN
    RETURN;
  END IF;

  BEGIN
    UPDATE public.sets
    SET close_reason = v_reason,
        closed_at = CASE WHEN v_reason IS NULL THEN NULL ELSE NOW() END
    WHERE set_id = p_set_id;
  EXCEPTION WHEN unique_violation THEN
    NULL; -- reopening would collide with a newer open set of the same colour
  END;
END
$$;

-- ---------------------------------------------------------------------------------
-- set_available_at — fruit that should be on a set just before `p_at`: the latest
-- effective fruit count before then (or the group's starting count — its ribbon count, or an
-- old bloom's flowers — if never counted), minus
-- harvests between that count and `p_at`. `p_exclude` leaves one log out, so a
-- correction is checked against the state *as it was* when that record was made.
--
-- The single definition of "available" for both new submissions and corrections —
-- they used to disagree (corrections skipped the domain rules entirely).
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_available_at(p_set UUID, p_at TIMESTAMPTZ, p_exclude UUID DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_count INTEGER;
  v_since TIMESTAMPTZ;
  v_harvested INTEGER;
BEGIN
  SELECT (e.form_data->>'fruit_count')::int, e.submitted_at INTO v_count, v_since
  FROM public.effective_task_logs e
  WHERE e.set_id = p_set AND e.task_type = 'fruit_check' AND e.submitted_at < p_at
    AND e.log_id IS DISTINCT FROM p_exclude AND (e.form_data->>'fruit_count') ~ '^\d+$'
  ORDER BY e.submitted_at DESC
  LIMIT 1;

  IF v_since IS NULL THEN
    SELECT public.set_start_count(e.task_type, e.form_data)
    INTO v_count
    FROM public.sets s JOIN public.effective_task_logs e ON e.log_id = s.bloom_log_id
    WHERE s.set_id = p_set;
    v_since := '-infinity';
  END IF;

  SELECT COALESCE(SUM(public.grade_total(e.form_data->'grade_counts')), 0)::int INTO v_harvested
  FROM public.effective_task_logs e
  WHERE e.set_id = p_set AND e.task_type = 'harvest'
    AND e.submitted_at > v_since AND e.submitted_at < p_at
    AND e.log_id IS DISTINCT FROM p_exclude;

  RETURN COALESCE(v_count, 0) - v_harvested;
END
$$;

-- ---------------------------------------------------------------------------------
-- sync_pest_alert — make a pest inspection's alert match its (current) severity:
-- moderate → tier 2, severe → tier 1, none/mild → no open alert. Used on submit and on
-- correction, so changing "mild" to "severe" raises the alert and the reverse clears it.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_pest_alert(
  p_root UUID, p_severity TEXT, p_tree TEXT, p_worker UUID
) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_alert UUID;
  v_tier alert_tier;
BEGIN
  SELECT alert_id INTO v_alert FROM public.alerts
  WHERE triggered_by_log_id = p_root AND category = 'farm_health' AND subtype LIKE 'pest\_%'
    AND status IN ('open', 'reviewed')
  LIMIT 1;

  IF p_severity IN ('moderate', 'severe') THEN
    v_tier := CASE WHEN p_severity = 'severe' THEN 'tier_1' ELSE 'tier_2' END;
    IF v_alert IS NULL THEN
      INSERT INTO public.alerts (tier, category, subtype, tree_id, worker_id, triggered_by_log_id)
      VALUES (v_tier, 'farm_health', 'pest_' || p_severity, p_tree, p_worker, p_root);
    ELSE
      UPDATE public.alerts SET tier = v_tier, subtype = 'pest_' || p_severity WHERE alert_id = v_alert;
    END IF;
  ELSIF v_alert IS NOT NULL THEN
    UPDATE public.alerts
    SET status = 'dismissed', resolution_action_taken = 'corrected', resolution_resolved_at = NOW()
    WHERE alert_id = v_alert;
  END IF;
END
$$;

-- Keep a harvest's over-harvest alert in step with its flag (raise once / clear on fix).
CREATE OR REPLACE FUNCTION public.sync_over_harvest_alert(
  p_root UUID, p_exceeds BOOLEAN, p_tree TEXT, p_worker UUID
) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_exceeds THEN
    IF NOT EXISTS (SELECT 1 FROM public.alerts WHERE triggered_by_log_id = p_root
                   AND subtype = 'harvest_exceeds_set' AND status IN ('open', 'reviewed')) THEN
      INSERT INTO public.alerts (tier, category, subtype, tree_id, worker_id, triggered_by_log_id)
      VALUES ('tier_2', 'compliance', 'harvest_exceeds_set', p_tree, p_worker, p_root);
    END IF;
  ELSE
    UPDATE public.alerts
    SET status = 'dismissed', resolution_action_taken = 'corrected', resolution_resolved_at = NOW()
    WHERE triggered_by_log_id = p_root AND subtype = 'harvest_exceeds_set' AND status IN ('open', 'reviewed');
  END IF;
END
$$;

-- ---------------------------------------------------------------------------------
-- submit_task_log(p) — insert a validated log and all its consequences atomically.
--
-- p: the task_logs columns as JSON (tree_id, task_def_id, task_type, worker_id,
--    submission_id, submitted_at, form_opened_at, qr_scanned_at, qr_value, gps_*,
--    form_data, photo_*, validation_status, validation_flags, notes_text).
--    case_id / step_id: for problem_treat / problem_check, the case and plan step the
--    (signed) form was opened for.
-- Returns {log_id, validation_status, validation_flags, set_id, case_id[, duplicate]} or {error, ...}.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_task_log(p JSONB)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_type       TEXT := p->>'task_type';
  v_tree       TEXT := p->>'tree_id';
  v_worker     UUID := (p->>'worker_id')::uuid;
  v_submission UUID := NULLIF(p->>'submission_id', '')::uuid;
  v_at         TIMESTAMPTZ := (p->>'submitted_at')::timestamptz;
  v_form       JSONB := COALESCE(p->'form_data', '{}'::jsonb);
  v_flags      TEXT[] := COALESCE(ARRAY(SELECT jsonb_array_elements_text(p->'validation_flags')), '{}');
  v_status     validation_status := (p->>'validation_status')::validation_status;
  v_variety    TEXT;
  v_color      generation_color;
  v_set_id     UUID;
  v_open       BOOLEAN;
  v_available  INTEGER;
  v_count      INTEGER;
  v_total      INTEGER;
  v_days       INTEGER;
  v_bloom      DATE;
  v_log_id     UUID;
  v_existing   RECORD;
  v_fraud      TEXT;
  v_case_id    UUID;
  v_case       RECORD; -- a problem_cases row (RECORD: 014 runs before 024 creates the table)
  v_new_case   BOOLEAN := FALSE; -- a report that opened its case (not one merged into a live case)
  v_mine_at    TIMESTAMPTZ;
  v_step       TEXT := NULLIF(p->>'step_id', '');
  v_plan_id    UUID; -- care plans (030): the plan and step a care_* log belongs to
  v_plan_step  TEXT := NULLIF(p->>'plan_step_id', '');
  v_stage      TEXT := NULLIF(p->>'stage_id', ''); -- growth stages (041): the stage a stage_check records
  v_key        TEXT;
  v_season     RECORD; -- the tree's open season (041 open_season_of): its first-bloom log and date
  v_err        JSONB;
BEGIN
  -- Lock the tree row: serializes every set-touching write for one tree (submit, correct,
  -- void all take this lock first), so the checks below can't race. A submission token is
  -- bound to one tree, so this also serializes retries of the same submission.
  SELECT variety INTO v_variety FROM public.trees WHERE tree_id = v_tree FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'tree_not_found');
  END IF;

  -- Idempotency: the same form submitted twice returns the first result.
  IF v_submission IS NOT NULL THEN
    SELECT log_id, validation_status, validation_flags INTO v_existing
    FROM public.task_logs WHERE submission_id = v_submission;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'log_id', v_existing.log_id,
        'validation_status', v_existing.validation_status,
        'validation_flags', to_jsonb(v_existing.validation_flags),
        'set_id', public.set_of_log(v_existing.log_id),
        'case_id', (SELECT case_id FROM public.task_logs WHERE log_id = v_existing.log_id),
        'merged', EXISTS (SELECT 1 FROM public.task_logs l JOIN public.problem_cases c ON c.case_id = l.case_id
                          WHERE l.log_id = v_existing.log_id AND l.task_type = 'problem_report'
                            AND c.report_log_id IS DISTINCT FROM l.log_id),
        'duplicate', true
      );
    END IF;
  END IF;

  -- The season's first bloom (041, farm Dec 2026): recorded once per tree per season — no
  -- ribbon, no flower count. Ribbon groups come later, after the last fruit thinning.
  IF v_type = 'bloom_log' THEN
    SELECT * INTO v_season FROM public.open_season_of(v_tree);
    IF FOUND THEN
      RETURN jsonb_build_object('error', 'bloom_already_recorded', 'bloom_date', v_season.bloom_date);
    END IF;

  -- Ribbons tied after the last thinning (041): one colour = one group of fruit (a set),
  -- with its fruit count. submit_ribbon_tags splits a multi-colour form into one call per
  -- colour, so here ribbon_counts holds exactly one colour.
  ELSIF v_type = 'ribbon_tag' THEN
    SELECT * INTO v_season FROM public.open_season_of(v_tree);
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', 'no_bloom_recorded');
    END IF;
    IF jsonb_typeof(v_form->'ribbon_counts') <> 'object'
       OR (SELECT count(*) FROM jsonb_object_keys(v_form->'ribbon_counts')) <> 1 THEN
      RETURN jsonb_build_object('error', 'invalid_color');
    END IF;
    v_key := (SELECT k FROM jsonb_object_keys(v_form->'ribbon_counts') k);
    IF NOT (v_key = ANY (enum_range(NULL::generation_color)::text[])) THEN
      RETURN jsonb_build_object('error', 'invalid_color');
    END IF;
    v_color := v_key::generation_color;
    IF public.grade_total(v_form->'ribbon_counts') <= 0 THEN
      RETURN jsonb_build_object('error', 'empty_ribbons');
    END IF;
    IF EXISTS (SELECT 1 FROM public.sets
               WHERE tree_id = v_tree AND color = v_color AND closed_at IS NULL) THEN
      RETURN jsonb_build_object('error', 'ribbon_in_use', 'color', v_color);
    END IF;

  -- "I did this" for a growth stage (041): a tree-level stage needs the tree's open season;
  -- a group-level one an open group (set) on this tree. Stage and group are signed into the
  -- log token by start-log.
  ELSIF v_type = 'stage_check' THEN
    v_err := public.check_stage_log(v_tree, v_stage, NULLIF(p->>'set_id', '')::uuid);
    IF v_err IS NOT NULL THEN
      RETURN v_err;
    END IF;
    v_set_id := NULLIF(p->>'set_id', '')::uuid;

  ELSIF v_type IN ('harvest', 'fruit_check') THEN
    BEGIN
      v_set_id := (v_form->>'set_id')::uuid;
    EXCEPTION WHEN others THEN
      v_set_id := NULL;
    END;
    SELECT (closed_at IS NULL) INTO v_open FROM public.sets WHERE set_id = v_set_id AND tree_id = v_tree;
    IF NOT COALESCE(v_open, FALSE) THEN
      RETURN jsonb_build_object('error', 'set_not_open');
    END IF;
    v_available := public.set_available_at(v_set_id, v_at);

    IF v_type = 'fruit_check' THEN
      v_count := CASE WHEN (v_form->>'fruit_count') ~ '^\d+$' THEN (v_form->>'fruit_count')::int END;
      IF v_count IS NULL THEN
        RETURN jsonb_build_object('error', 'invalid_fruit_count');
      END IF;
      -- A recount can only go down: fruit drops, it doesn't appear.
      IF v_count > GREATEST(v_available, 0) THEN
        RETURN jsonb_build_object('error', 'fruit_count_exceeds_remaining', 'remaining', GREATEST(v_available, 0));
      END IF;
    ELSE
      v_total := public.grade_total(v_form->'grade_counts');
      IF v_total = 0 AND COALESCE(v_form->>'final_pick', 'false') <> 'true' THEN
        RETURN jsonb_build_object('error', 'empty_harvest');
      END IF;
      -- Harvesting more than the bloom log accounts for is allowed (miscounts happen in
      -- the field) but flagged for the manager.
      IF v_total > v_available THEN
        v_flags := array_append(v_flags, 'harvest_exceeds_set');
        v_status := 'flagged';
      END IF;
    END IF;

  -- Problems (024, 042). A report is photos + how bad: it opens NO case — the zone's
  -- supervisor sorts it into problems (sort_problem_report, 042). A problem_type left in the
  -- form (an old client or restored draft) is ignored. Treatments and checks must target a
  -- live case on THIS tree, and a plan step of that case's problem and of the right kind (or
  -- no step: an extra one); they name everyone who did the work (form_data.doers).
  ELSIF v_type = 'problem_report' THEN
    v_form := v_form - 'problem_type';
    v_case_id := NULL;
    v_step := NULL;

  ELSIF v_type IN ('problem_treat', 'problem_check') THEN
    BEGIN
      v_case_id := NULLIF(p->>'case_id', '')::uuid;
    EXCEPTION WHEN others THEN
      v_case_id := NULL;
    END;
    SELECT * INTO v_case FROM public.problem_cases WHERE case_id = v_case_id AND tree_id = v_tree;
    IF NOT FOUND OR v_case.status NOT IN ('open', 'ready_to_close') THEN
      RETURN jsonb_build_object('error', 'case_not_open');
    END IF;
    IF v_step IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.problem_steps
      WHERE step_id = v_step AND problem_type_id = v_case.problem_type_id
        AND kind = CASE WHEN v_type = 'problem_treat' THEN 'treat' ELSE 'check' END
    ) THEN
      RETURN jsonb_build_object('error', 'invalid_step');
    END IF;
    v_err := public.check_doers(v_form);
    IF v_err IS NOT NULL THEN
      RETURN v_err;
    END IF;

  -- Care plans (030): a step log must target this tree's open plan, a step of it that opens
  -- this form, not one already done, and a supervisor for staff-only steps.
  ELSIF v_type LIKE 'care\_%' THEN
    BEGIN
      v_plan_id := NULLIF(p->>'plan_id', '')::uuid;
    EXCEPTION WHEN others THEN
      v_plan_id := NULL;
    END;
    v_err := public.check_care_log(v_tree, v_worker, v_plan_id, v_plan_step, p->>'task_def_id');
    IF v_err IS NOT NULL THEN
      RETURN v_err;
    END IF;
  END IF;

  IF v_type NOT IN ('problem_treat', 'problem_check') THEN
    v_step := NULL;
  END IF;
  IF v_type NOT LIKE 'care\_%' THEN
    v_plan_id := NULL;
    v_plan_step := NULL;
  END IF;
  IF v_type <> 'stage_check' THEN
    v_stage := NULL;
  END IF;

  INSERT INTO public.task_logs (
    tree_id, task_def_id, task_type, worker_id, set_id, case_id, step_id, plan_id, plan_step_id, stage_id, zone_spray_id, submission_id,
    submitted_at, form_opened_at, qr_scanned_at, qr_value,
    gps_lat, gps_long, gps_delta_meters, gps_accuracy_m,
    form_data, photo_required, photo_requirement_reason, photo_audit_selection_seed, photo_url,
    validation_status, validation_flags, notes_text
  ) VALUES (
    v_tree, p->>'task_def_id', v_type, v_worker, v_set_id, v_case_id, v_step, v_plan_id, v_plan_step, v_stage,
    NULLIF(p->>'zone_spray_id', '')::uuid, -- only log_zone_spray (031) sets it; submit-log never passes it
    v_submission,
    v_at, (p->>'form_opened_at')::timestamptz,
    (p->>'qr_scanned_at')::timestamptz, p->>'qr_value',
    (p->>'gps_lat')::numeric, (p->>'gps_long')::numeric, (p->>'gps_delta_meters')::numeric,
    (p->>'gps_accuracy_m')::numeric,
    v_form, COALESCE((p->>'photo_required')::boolean, FALSE),
    COALESCE((p->>'photo_requirement_reason')::photo_requirement_reason, 'none'),
    p->>'photo_audit_selection_seed', p->>'photo_url',
    v_status, v_flags, p->>'notes_text'
  )
  RETURNING log_id INTO v_log_id;
  PERFORM public.rollup_apply(v_log_id, 1); -- daily rollups (016) — same transaction

  -- A ribbon colour starts its group. Its dates count from the season's first bloom (a rough
  -- estimate, farm's choice); the farm's sheet harvests at day 120–135 for Monthong.
  IF v_type = 'ribbon_tag' THEN
    v_days  := public.maturation_days(v_variety);
    v_bloom := v_season.bloom_date;
    INSERT INTO public.sets (tree_id, color, bloom_log_id, season_log_id, bloom_date, estimated_maturation_days,
                             harvest_window_start, harvest_window_end)
    VALUES (v_tree, v_color, v_log_id, v_season.season_log_id, v_bloom, v_days, v_bloom + v_days, v_bloom + (v_days + 15))
    RETURNING set_id INTO v_set_id;
  END IF;

  IF v_type = 'pest_inspection' THEN
    PERFORM public.sync_pest_alert(v_log_id, v_form->>'severity', v_tree, v_worker);
  END IF;

  IF v_type = 'problem_report' AND v_new_case THEN
    UPDATE public.problem_cases SET report_log_id = v_log_id WHERE case_id = v_case_id;
  END IF;
  IF v_type LIKE 'problem\_%' THEN
    PERFORM public.sync_problem_alerts(v_log_id, v_type, v_form, v_tree, v_worker);
    PERFORM public.sync_case(v_case_id);
  END IF;
  IF v_plan_id IS NOT NULL THEN
    PERFORM public.sync_plan(v_plan_id);
    PERFORM public.sync_care_alert(v_log_id); -- a worker's "gone" on PH-08 → supervisor alert
  END IF;

  -- Presence alerts. A scanned QR that belongs to another tree is urgent (tier 1). A GPS
  -- fix outside the farm fence is "needs review" (tier 2). (gps_off_tree — the old
  -- per-tree check, retired Dec 2026 — is still honoured for older clients/data.)
  IF 'qr_mismatch' = ANY(v_flags) THEN
    v_fraud := 'qr_mismatch';
  ELSIF 'gps_off_farm' = ANY(v_flags) THEN
    v_fraud := 'gps_off_farm';
  ELSIF 'gps_off_tree' = ANY(v_flags) THEN
    v_fraud := 'gps_off_tree';
  END IF;
  IF v_fraud IS NOT NULL THEN
    INSERT INTO public.alerts (tier, category, subtype, tree_id, worker_id, triggered_by_log_id)
    VALUES (CASE WHEN v_fraud = 'qr_mismatch' THEN 'tier_1' ELSE 'tier_2' END::alert_tier,
            'fraud_signal', v_fraud, v_tree, v_worker, v_log_id);
  END IF;

  IF v_type = 'harvest' THEN
    PERFORM public.sync_over_harvest_alert(v_log_id, 'harvest_exceeds_set' = ANY (v_flags), v_tree, v_worker);
  END IF;

  IF v_type IN ('harvest', 'fruit_check') THEN
    PERFORM public.sync_set(v_set_id);
  END IF;
  -- The season's last pick on this tree (no open set left) starts its post-harvest plan (030).
  IF v_type = 'harvest' THEN
    PERFORM public.maybe_start_post_harvest(v_tree, v_log_id, v_at);
  END IF;

  RETURN jsonb_build_object(
    'log_id', v_log_id,
    'validation_status', v_status,
    'validation_flags', to_jsonb(v_flags),
    'set_id', v_set_id,
    'case_id', v_case_id,
    'plan_id', v_plan_id,
    'merged', FALSE -- 035's merge; reports no longer join cases on submit (042)
  );
END
$$;

-- Shared guard for correct/void: resolves any row in a chain to its root and locks it.
-- Lock order is ALWAYS tree → root, the same as submit_task_log, so a correction/void and
-- a new submission on the same tree serialize: sync_set then always sees the other's
-- committed rows (otherwise a void and a set-emptying harvest could leave a set closed
-- with fruit remaining).
--
-- Who may amend: a worker only their OWN record, and only on the Bangkok day it was
-- logged (correction_window_closed after that); staff (p_staff) any record, any time.
-- The earlier (p_log_id, p_worker) signatures are dropped so a re-run leaves no overload.
DROP FUNCTION IF EXISTS public.lock_log_root(UUID, UUID);
DROP FUNCTION IF EXISTS public.correct_task_log(UUID, UUID, JSONB, validation_status, TEXT[], TEXT);
DROP FUNCTION IF EXISTS public.void_task_log(UUID, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.lock_log_root(p_log_id UUID, p_actor UUID, p_staff BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_root_id   UUID;
  v_tree      TEXT;
  v_owner     UUID;
  v_submitted TIMESTAMPTZ;
BEGIN
  SELECT COALESCE(correction_of_log_id, log_id), tree_id INTO v_root_id, v_tree
  FROM public.task_logs WHERE log_id = p_log_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;

  PERFORM 1 FROM public.trees WHERE tree_id = v_tree FOR UPDATE;
  SELECT worker_id, submitted_at INTO v_owner, v_submitted
  FROM public.task_logs WHERE log_id = v_root_id FOR UPDATE;
  IF NOT p_staff THEN
    IF v_owner <> p_actor THEN
      RETURN jsonb_build_object('error', 'forbidden');
    END IF;
    IF (v_submitted AT TIME ZONE 'Asia/Bangkok')::date <> (NOW() AT TIME ZONE 'Asia/Bangkok')::date THEN
      RETURN jsonb_build_object('error', 'correction_window_closed');
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.task_logs
             WHERE correction_of_log_id = v_root_id AND correction_type = 'void') THEN
    RETURN jsonb_build_object('error', 'already_voided');
  END IF;
  RETURN jsonb_build_object('root_id', v_root_id);
END
$$;

-- The set a log belongs to: its set_id, or the set a bloom log created.
CREATE OR REPLACE FUNCTION public.set_of_log(p_root_id UUID)
RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (SELECT set_id FROM public.task_logs WHERE log_id = p_root_id),
    (SELECT set_id FROM public.sets WHERE bloom_log_id = p_root_id)
  )
$$;

-- ---------------------------------------------------------------------------------
-- correct_task_log — append a correction row, re-applying the same domain rules as a
-- new submission:
--   * fruit count: can't exceed what was available when the count was made;
--   * harvest: the over-harvest flag (and its alert) is recomputed, both ways;
--   * pest: the pest alert follows the corrected severity.
-- Fields that identify a set (the bloom's ribbon colour, a harvest/fruit-check's set)
-- cannot be changed: that would silently move fruit between sets. Void and re-log.
--
-- p_flags carries the presence/timing flags of the original visit plus recomputed
-- value-range flags (from TypeScript); domain flags are owned here. The status follows
-- the final flags. The correction row stays the record's worker's (worker_id) and names
-- who made it (amended_by): the worker themself, or a manager (p_staff).
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.correct_task_log(
  p_log_id UUID, p_actor UUID, p_staff BOOLEAN, p_form JSONB, p_flags TEXT[], p_reason TEXT
) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_guard     JSONB;
  v_root      public.task_logs;
  v_eff       JSONB;
  v_new       UUID;
  v_set       UUID;
  v_flags     TEXT[] := array_remove(COALESCE(p_flags, '{}'), 'harvest_exceeds_set');
  v_available INTEGER;
  v_count     INTEGER;
  v_total     INTEGER;
  v_exceeds   BOOLEAN := FALSE;
  v_err       JSONB;
BEGIN
  v_guard := public.lock_log_root(p_log_id, p_actor, p_staff);
  IF v_guard ? 'error' THEN
    RETURN v_guard;
  END IF;
  SELECT * INTO v_root FROM public.task_logs WHERE log_id = (v_guard->>'root_id')::uuid;
  SELECT form_data INTO v_eff FROM public.effective_task_logs WHERE log_id = v_root.log_id;

  IF v_root.task_type = 'bloom_log' AND (p_form->>'color') IS DISTINCT FROM (v_eff->>'color') THEN
    RETURN jsonb_build_object('error', 'locked_field', 'field', 'color');
  END IF;
  -- A ribbon log's colour identifies its group (041): its count can be fixed, not its colour.
  IF v_root.task_type = 'ribbon_tag' AND (
       jsonb_typeof(p_form->'ribbon_counts') <> 'object'
       OR ARRAY(SELECT jsonb_object_keys(p_form->'ribbon_counts') ORDER BY 1)
          IS DISTINCT FROM ARRAY(SELECT jsonb_object_keys(v_eff->'ribbon_counts') ORDER BY 1)) THEN
    RETURN jsonb_build_object('error', 'locked_field', 'field', 'ribbon_counts');
  END IF;
  IF v_root.task_type = 'ribbon_tag' AND public.grade_total(p_form->'ribbon_counts') <= 0 THEN
    RETURN jsonb_build_object('error', 'empty_ribbons');
  END IF;
  IF v_root.task_type IN ('harvest', 'fruit_check')
     AND (p_form->>'set_id') IS DISTINCT FROM v_root.set_id::text THEN
    RETURN jsonb_build_object('error', 'locked_field', 'field', 'set_id');
  END IF;
  -- A report's problem identifies its case: a wrong diagnosis is fixed by a manager on
  -- the case (set_problem_type), not by rewriting the report.
  -- (042: reports no longer carry one; a correction that leaves it out keeps it.)
  IF v_root.task_type = 'problem_report' AND NOT p_form ? 'problem_type' AND v_eff ? 'problem_type' THEN
    p_form := p_form || jsonb_build_object('problem_type', v_eff->'problem_type');
  END IF;
  IF v_root.task_type = 'problem_report' AND (p_form->>'problem_type') IS DISTINCT FROM (v_eff->>'problem_type') THEN
    RETURN jsonb_build_object('error', 'locked_field', 'field', 'problem_type');
  END IF;

  IF v_root.task_type = 'problem_report' AND NOT p_staff
     AND EXISTS (SELECT 1 FROM public.problem_report_reviews WHERE report_log_id = v_root.log_id) THEN
    RETURN jsonb_build_object('error', 'report_already_sorted');
  END IF;
  IF v_root.task_type IN ('problem_treat', 'problem_check') THEN
    -- People already named on the record (or its recorder, when none were) may have been
    -- deactivated since: fixing the product mustn't force rewriting who did the work (044).
    v_err := public.check_new_doers(p_form, COALESCE(v_eff->'doers', jsonb_build_array(v_root.worker_id::text)));
    IF v_err IS NOT NULL THEN
      RETURN v_err;
    END IF;
  END IF;

  v_set := public.set_of_log(v_root.log_id);

  IF v_root.task_type = 'fruit_check' THEN
    v_count := CASE WHEN (p_form->>'fruit_count') ~ '^\d+$' THEN (p_form->>'fruit_count')::int END;
    IF v_count IS NULL THEN
      RETURN jsonb_build_object('error', 'invalid_fruit_count');
    END IF;
    v_available := public.set_available_at(v_set, v_root.submitted_at, v_root.log_id);
    IF v_count > GREATEST(v_available, 0) THEN
      RETURN jsonb_build_object('error', 'fruit_count_exceeds_remaining', 'remaining', GREATEST(v_available, 0));
    END IF;
  ELSIF v_root.task_type = 'harvest' THEN
    v_total := public.grade_total(p_form->'grade_counts');
    IF v_total = 0 AND COALESCE(p_form->>'final_pick', 'false') <> 'true' THEN
      RETURN jsonb_build_object('error', 'empty_harvest');
    END IF;
    v_exceeds := v_total > public.set_available_at(v_set, v_root.submitted_at, v_root.log_id);
    IF v_exceeds THEN
      v_flags := array_append(v_flags, 'harvest_exceeds_set');
    END IF;
  END IF;

  PERFORM public.rollup_apply(v_root.log_id, -1); -- remove the old contribution…
  INSERT INTO public.task_logs (
    tree_id, task_def_id, task_type, assignment_id, worker_id, set_id,
    submitted_at, form_opened_at, qr_scanned_at, qr_value, gps_lat, gps_long, gps_delta_meters, gps_accuracy_m,
    form_data, photo_required, photo_requirement_reason, photo_url,
    validation_status, validation_flags,
    correction_of_log_id, correction_type, correction_reason, amended_by
  ) VALUES (
    v_root.tree_id, v_root.task_def_id, v_root.task_type, v_root.assignment_id, v_root.worker_id, v_root.set_id,
    -- clock_timestamp(), not NOW(): two amendments in one transaction must still order.
    clock_timestamp(), clock_timestamp(), v_root.qr_scanned_at, v_root.qr_value, v_root.gps_lat, v_root.gps_long, v_root.gps_delta_meters, v_root.gps_accuracy_m,
    p_form, FALSE, 'none', v_root.photo_url,
    CASE WHEN cardinality(v_flags) > 0 THEN 'flagged' ELSE 'passed' END::validation_status, v_flags,
    v_root.log_id, 'correction', p_reason, p_actor
  )
  RETURNING log_id INTO v_new;
  PERFORM public.rollup_apply(v_root.log_id, 1); -- …and add the corrected one

  IF v_root.task_type = 'harvest' THEN
    PERFORM public.sync_over_harvest_alert(v_root.log_id, v_exceeds, v_root.tree_id, v_root.worker_id);
  ELSIF v_root.task_type = 'pest_inspection' THEN
    PERFORM public.sync_pest_alert(v_root.log_id, p_form->>'severity', v_root.tree_id, v_root.worker_id);
  ELSIF v_root.task_type LIKE 'problem\_%' THEN
    PERFORM public.sync_problem_alerts(v_root.log_id, v_root.task_type, p_form, v_root.tree_id, v_root.worker_id);
    PERFORM public.sync_case(v_root.case_id);
  ELSIF v_root.plan_id IS NOT NULL THEN
    PERFORM public.sync_plan(v_root.plan_id); -- e.g. the day-120 decision changed
    PERFORM public.sync_care_alert(v_root.log_id);
  END IF;

  IF v_set IS NOT NULL THEN
    PERFORM public.sync_set(v_set);
  END IF;
  -- A corrected harvest may undo (or now be) the season's last pick (030).
  IF v_root.task_type = 'harvest' THEN
    PERFORM public.resync_harvest_plan(v_root.log_id, v_root.tree_id);
  END IF;

  RETURN jsonb_build_object('log_id', v_new, 'root_id', v_root.log_id);
END
$$;

-- ---------------------------------------------------------------------------------
-- void_task_log — append a void row. A bloom can't be voided once its set has fruit
-- checks or harvests (those would be orphaned). Open tier-2/3 farm-health/compliance
-- alerts the log raised are dismissed with it. Fraud alerts and every tier-1 (urgent)
-- alert are deliberately kept open — otherwise voiding would be a way to erase evidence,
-- e.g. a severe-pest report retracted seconds after it was raised.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_task_log(p_log_id UUID, p_actor UUID, p_staff BOOLEAN, p_reason TEXT)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_guard JSONB;
  v_root  public.task_logs;
  v_new   UUID;
  v_set   UUID;
BEGIN
  v_guard := public.lock_log_root(p_log_id, p_actor, p_staff);
  IF v_guard ? 'error' THEN
    RETURN v_guard;
  END IF;
  SELECT * INTO v_root FROM public.task_logs WHERE log_id = (v_guard->>'root_id')::uuid;
  v_set := public.set_of_log(v_root.log_id);

  IF v_root.task_type IN ('bloom_log', 'ribbon_tag') AND EXISTS (
    SELECT 1 FROM public.effective_task_logs WHERE set_id = v_set
  ) THEN
    RETURN jsonb_build_object('error', 'set_has_activity');
  END IF;
  -- A season's first bloom (041) can't go once ribbon groups have been tied from it.
  IF v_root.task_type = 'bloom_log' AND v_set IS NULL
     AND public.season_has_groups(v_root.log_id) THEN
    RETURN jsonb_build_object('error', 'season_has_groups');
  END IF;
  -- Likewise the report that opened a case, once the case has anything else (treatments,
  -- checks, another worker's report). A report added to a live case (035) can always go.
  -- A sorted report (042) is the supervisor's evidence: only staff can void it (its cases stand).
  IF v_root.task_type = 'problem_report' AND NOT p_staff
     AND EXISTS (SELECT 1 FROM public.problem_report_reviews WHERE report_log_id = v_root.log_id) THEN
    RETURN jsonb_build_object('error', 'report_already_sorted');
  END IF;
  IF v_root.task_type = 'problem_report'
     AND EXISTS (SELECT 1 FROM public.problem_cases WHERE case_id = v_root.case_id AND report_log_id = v_root.log_id)
     AND EXISTS (SELECT 1 FROM public.problem_case_logs WHERE case_id = v_root.case_id AND log_id <> v_root.log_id) THEN
    RETURN jsonb_build_object('error', 'case_has_activity');
  END IF;

  PERFORM public.rollup_apply(v_root.log_id, -1); -- a voided record contributes nothing
  INSERT INTO public.task_logs (
    tree_id, task_def_id, task_type, assignment_id, worker_id, set_id,
    submitted_at, form_opened_at, qr_scanned_at, qr_value,
    form_data, photo_required, photo_requirement_reason,
    validation_status, validation_flags,
    correction_of_log_id, correction_type, correction_reason, amended_by
  ) VALUES (
    v_root.tree_id, v_root.task_def_id, v_root.task_type, v_root.assignment_id, v_root.worker_id, v_root.set_id,
    clock_timestamp(), clock_timestamp(), v_root.qr_scanned_at, v_root.qr_value,
    '{}'::jsonb, FALSE, 'none',
    'passed', '{}',
    v_root.log_id, 'void', p_reason, p_actor
  )
  RETURNING log_id INTO v_new;

  UPDATE public.alerts
  SET status = 'dismissed',
      resolution_action_taken = 'source_log_voided',
      resolution_resolved_at = NOW(),
      resolution_notes = p_reason
  WHERE triggered_by_log_id = v_root.log_id
    AND status IN ('open', 'reviewed')
    AND category IN ('farm_health', 'compliance')
    AND tier <> 'tier_1';

  IF v_set IS NOT NULL THEN
    PERFORM public.sync_set(v_set);
  END IF;
  IF v_root.case_id IS NOT NULL THEN
    PERFORM public.sync_case(v_root.case_id);
  END IF;
  IF v_root.plan_id IS NOT NULL THEN
    PERFORM public.sync_plan(v_root.plan_id);
  END IF;
  -- A voided last pick cancels the plan it started, if nothing was logged on it yet (030).
  IF v_root.task_type = 'harvest' THEN
    PERFORM public.resync_harvest_plan(v_root.log_id, v_root.tree_id);
  END IF;

  RETURN jsonb_build_object('log_id', v_new, 'root_id', v_root.log_id);
END
$$;

-- ---------------------------------------------------------------------------------
-- manager_set_failed — a manager closes a set by hand as 'failed' (tree died, storm…)
-- or reopens one they closed. sync_set never overrides 'failed'; reopening hands the
-- set back to sync_set, which may close it again for a derived reason. Takes the tree
-- lock like every other set write.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manager_set_failed(p_set UUID, p_failed BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_set public.sets;
BEGIN
  SELECT * INTO v_set FROM public.sets WHERE set_id = p_set;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  PERFORM 1 FROM public.trees WHERE tree_id = v_set.tree_id FOR UPDATE;
  -- Read the set again under the lock: a harvest that closed it a moment ago must not have
  -- its close_reason overwritten with 'failed'.
  SELECT * INTO v_set FROM public.sets WHERE set_id = p_set;

  IF p_failed THEN
    IF v_set.closed_at IS NOT NULL THEN
      RETURN jsonb_build_object('error', 'set_not_open');
    END IF;
    UPDATE public.sets SET closed_at = NOW(), close_reason = 'failed' WHERE set_id = p_set;
  ELSE
    IF v_set.close_reason IS DISTINCT FROM 'failed' THEN
      RETURN jsonb_build_object('error', 'bad_request');
    END IF;
    BEGIN
      UPDATE public.sets SET closed_at = NULL, close_reason = NULL WHERE set_id = p_set;
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('error', 'ribbon_in_use', 'color', v_set.color);
    END;
    PERFORM public.sync_set(p_set);
  END IF;
  RETURN jsonb_build_object('set_id', p_set);
END
$$;

-- ---------------------------------------------------------------------------------
-- dashboard_snapshot — everything the manager overview needs, in ONE round trip,
-- pre-grouped by (zone, side) and by every time range at once. The client picks a
-- zone/range locally, so switching filters needs no further requests.
--
-- Ranges are Bangkok calendar periods: today, this week (Mon–), this month, this year.
--
-- p_sides limits every list to those zone sides (zoneKey: 'AL', 'D', …) — a supervisor
-- sees only their zones (owner, Dec 2026; users.zone_sides, 039). NULL = the whole farm
-- (owners, admins). Alerts without a tree only reach the whole-farm view.
-- The old one-argument signature is dropped first so no ambiguous overload remains.
-- ---------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.dashboard_snapshot(INTEGER);
CREATE OR REPLACE FUNCTION public.dashboard_snapshot(p_stale_days INTEGER DEFAULT 3, p_sides TEXT[] DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_local TIMESTAMP := NOW() AT TIME ZONE 'Asia/Bangkok';
  v_today TIMESTAMPTZ := date_trunc('day',   v_local) AT TIME ZONE 'Asia/Bangkok';
  v_week  TIMESTAMPTZ := date_trunc('week',  v_local) AT TIME ZONE 'Asia/Bangkok';
  v_month TIMESTAMPTZ := date_trunc('month', v_local) AT TIME ZONE 'Asia/Bangkok';
  v_year  TIMESTAMPTZ := date_trunc('year',  v_local) AT TIME ZONE 'Asia/Bangkok';
  -- The same bounds as Bangkok calendar dates, for the daily rollups.
  d_today DATE := v_local::date;
  d_week  DATE := date_trunc('week',  v_local)::date;
  d_month DATE := date_trunc('month', v_local)::date;
  d_year  DATE := date_trunc('year',  v_local)::date;
  v_stale TIMESTAMPTZ := NOW() - make_interval(days => p_stale_days);
  v_result JSONB;
BEGIN
  -- Counts and fruit come from the daily rollups (016) — their size grows with days ×
  -- zones × workers, not with the number of logs, so this stays fast as history grows.
  WITH log_counts AS (
    SELECT zone, side,
      SUM(n) FILTER (WHERE day >= d_today) AS today,
      SUM(n) FILTER (WHERE day >= d_week)  AS week,
      SUM(n) FILTER (WHERE day >= d_month) AS month,
      SUM(n) FILTER (WHERE day >= d_year)  AS year,
      SUM(n)                               AS "all"
    FROM public.daily_log_counts
    WHERE p_sides IS NULL OR zone || side = ANY(p_sides)
    GROUP BY zone, side
  ),
  fruit AS (
    SELECT zone, side, grade,
      COALESCE(SUM(n) FILTER (WHERE day >= d_today), 0) AS today,
      COALESCE(SUM(n) FILTER (WHERE day >= d_week),  0) AS week,
      COALESCE(SUM(n) FILTER (WHERE day >= d_month), 0) AS month,
      COALESCE(SUM(n) FILTER (WHERE day >= d_year),  0) AS year,
      COALESCE(SUM(n), 0)                               AS "all"
    FROM public.daily_fruit
    WHERE p_sides IS NULL OR zone || side = ANY(p_sides)
    GROUP BY zone, side, grade
  ),
  zones AS (
    SELECT zone, side, COUNT(*) AS n FROM public.trees
    WHERE status = 'active' AND (p_sides IS NULL OR zone || side = ANY(p_sides))
    GROUP BY zone, side
  ),
  stale AS (
    SELECT tree_id, zone, side, last_log_at,
      ROW_NUMBER() OVER (PARTITION BY zone, side ORDER BY last_log_at ASC NULLS FIRST, tree_id) AS rn
    FROM public.tree_summary
    WHERE status = 'active' AND (last_log_at IS NULL OR last_log_at < v_stale)
      AND (p_sides IS NULL OR zone || side = ANY(p_sides))
  )
  SELECT jsonb_build_object(
    'generatedAt', NOW(),
    'staleDays', p_stale_days,
    'bounds', jsonb_build_object('today', v_today, 'week', v_week, 'month', v_month, 'year', v_year),
    'zones', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('zone', zone, 'side', side, 'trees', n) ORDER BY zone, side) FROM zones
    ), '[]'::jsonb),
    'logCounts', COALESCE((SELECT jsonb_agg(to_jsonb(lc)) FROM log_counts lc), '[]'::jsonb),
    'fruit', COALESCE((SELECT jsonb_agg(to_jsonb(f)) FROM fruit f), '[]'::jsonb),
    'alerts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'alert_id', a.alert_id, 'tier', a.tier, 'category', a.category, 'subtype', a.subtype,
        'tree_id', a.tree_id, 'zone', t.zone, 'side', t.side, 'created_at', a.created_at
      ) ORDER BY a.created_at DESC)
      FROM public.alerts a LEFT JOIN public.trees t ON t.tree_id = a.tree_id
      WHERE a.status IN ('open', 'reviewed')
        AND (p_sides IS NULL OR t.zone || t.side = ANY(p_sides))
    ), '[]'::jsonb),
    'staleCounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('zone', zone, 'side', side, 'count', n))
      FROM (SELECT zone, side, COUNT(*) AS n FROM stale GROUP BY zone, side) sc
    ), '[]'::jsonb),
    'staleTrees', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'tree_id', tree_id, 'zone', zone, 'side', side, 'last_log_at', last_log_at
      ) ORDER BY last_log_at ASC NULLS FIRST, tree_id)
      FROM stale WHERE rn <= 20
    ), '[]'::jsonb),
    'overdueSets', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'set_id', s.set_id, 'tree_id', s.tree_id, 'zone', t.zone, 'side', t.side,
        'color', s.color, 'harvest_window_end', s.harvest_window_end, 'remaining', s.remaining
      ) ORDER BY s.harvest_window_end)
      FROM public.set_state s JOIN public.trees t ON t.tree_id = s.tree_id
      WHERE s.closed_at IS NULL AND s.harvest_window_end < d_today
        AND (p_sides IS NULL OR t.zone || t.side = ANY(p_sides))
    ), '[]'::jsonb),
    -- Live problem cases per zone (024/025) AND per assigned worker (036; worker_id NULL =
    -- unassigned): open, waiting for a manager to close, and with to-dos overdue. Summing
    -- over the workers gives the zone's counts; the dashboard's "Unassigned" tile and
    -- "workers with overdue problems" card read the split (owner, Dec 2026). Plus the
    -- overdue cases themselves (oldest first), with who has each.
    'problems', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('zone', zone, 'side', side, 'open', n_open,
                                          'ready', n_ready, 'overdue', n_overdue,
                                          'worker_id', worker_id, 'worker_name', worker_name))
      FROM (
        SELECT l.zone, l.side, a.worker_id,
          CASE WHEN NULLIF(btrim(u.display_name_en), '') IS NULL OR btrim(u.display_name_en) = u.display_name
               THEN u.display_name ELSE u.display_name || ' (' || btrim(u.display_name_en) || ')' END AS worker_name,
          COUNT(*) FILTER (WHERE l.status = 'open')::int AS n_open,
          COUNT(*) FILTER (WHERE l.status = 'ready_to_close')::int AS n_ready,
          COUNT(*) FILTER (WHERE l.overdue_count > 0)::int AS n_overdue
        FROM public.problem_case_list l
        LEFT JOIN public.problem_case_assignments a ON a.case_id = l.case_id
        LEFT JOIN public.users u ON u.id = a.worker_id
        WHERE l.status IN ('open', 'ready_to_close')
          AND (p_sides IS NULL OR l.zone || l.side = ANY(p_sides))
        GROUP BY l.zone, l.side, a.worker_id, u.display_name, u.display_name_en
      ) pz
    ), '[]'::jsonb),
    'overdueProblems', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'case_id', case_id, 'tree_id', tree_id, 'zone', zone, 'side', side,
        'name_th', name_th, 'name_my', name_my, 'name_en', name_en, 'icon', icon,
        'severity', severity, 'oldest_overdue', oldest_overdue,
        'worker_id', worker_id, 'worker_name', worker_name
      ) ORDER BY oldest_overdue, tree_id)
      FROM (
        SELECT l.*, a.worker_id,
          CASE WHEN NULLIF(btrim(u.display_name_en), '') IS NULL OR btrim(u.display_name_en) = u.display_name
               THEN u.display_name ELSE u.display_name || ' (' || btrim(u.display_name_en) || ')' END AS worker_name
        FROM public.problem_case_list l
        LEFT JOIN public.problem_case_assignments a ON a.case_id = l.case_id
        LEFT JOIN public.users u ON u.id = a.worker_id
        WHERE l.status = 'open' AND l.overdue_count > 0
          AND (p_sides IS NULL OR l.zone || l.side = ANY(p_sides))
        ORDER BY l.oldest_overdue, l.tree_id LIMIT 100
      ) op
    ), '[]'::jsonb),
    -- The 20 newest per zone: a LIMIT per zone walking the recent-roots index, instead of
    -- ranking every log with a window function.
    'recentLogs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'log_id', r.log_id, 'tree_id', r.tree_id, 'zone', r.zone, 'side', r.side,
        'task_def_id', r.task_def_id, 'task_type', r.task_type, 'worker_name', r.worker_name,
        'submitted_at', r.submitted_at, 'validation_status', r.validation_status,
        'validation_flags', r.validation_flags
      ) ORDER BY r.submitted_at DESC)
      FROM zones z
      CROSS JOIN LATERAL (
        SELECT e.* FROM public.effective_task_logs e
        WHERE e.zone = z.zone AND e.side = z.side
        ORDER BY e.submitted_at DESC
        LIMIT 20
      ) r
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END
$$;

-- These RPCs are called only by the server with the service-role key. Supabase grants
-- EXECUTE on new public functions to anon/authenticated by default; revoke it so they
-- can't be called directly through PostgREST with a user's JWT.
REVOKE EXECUTE ON FUNCTION public.submit_task_log(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.correct_task_log(UUID, UUID, BOOLEAN, JSONB, TEXT[], TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.void_task_log(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.lock_log_root(UUID, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_set(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dashboard_snapshot(INTEGER, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_available_at(UUID, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_pest_alert(UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_over_harvest_alert(UUID, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.manager_set_failed(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
