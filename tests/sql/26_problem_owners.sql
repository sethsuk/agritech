-- 037 + dashboard_snapshot: who has each live problem (owner, Dec 2026 — problems nobody
-- has get neglected; supervisors see the unassigned ones and who is behind).
DO $$
DECLARE
  w1 uuid; c_mine uuid; c_free uuid; snap jsonb; r jsonb;
  before public.worker_problem_load; after public.worker_problem_load;
BEGIN
  w1 := pg_temp.worker();
  SELECT * INTO before FROM public.worker_problem_load WHERE worker_id = w1;

  c_mine := (pg_temp.submit('problem_report_v1', 'problem_report', '{"problem_type":"root_rot","location":["root"],"severity":"2","photo_spot":"x"}', 10)->>'case_id')::uuid;
  c_free := (pg_temp.submit('problem_report_v1', 'problem_report', '{"problem_type":"thrips","location":["leaf"],"severity":"2","photo_spot":"x"}', 20)->>'case_id')::uuid;
  -- c_mine was reported 10 days ago (its day-0 step is overdue) and is assigned to w1;
  -- c_free is new and nobody has it.
  UPDATE public.problem_cases SET plan_started_at = now() - interval '10 days', opened_at = now() - interval '10 days' WHERE case_id = c_mine;
  INSERT INTO public.problem_case_assignments (case_id, worker_id, assigned_by) VALUES (c_mine, w1, w1);

  snap := public.dashboard_snapshot(3);
  -- Zone Z side L, split by worker: nobody → c_free (not overdue); w1 → c_mine (overdue).
  SELECT z INTO r FROM jsonb_array_elements(snap->'problems') z
   WHERE z->>'zone' = 'Z' AND z->>'side' = 'L' AND z->>'worker_id' IS NULL;
  ASSERT (r->>'open')::int >= 1, 'unassigned row counts the free case: ' || COALESCE(r::text, 'none');
  ASSERT r->>'worker_name' IS NULL, 'no name for nobody';
  SELECT z INTO r FROM jsonb_array_elements(snap->'problems') z
   WHERE z->>'zone' = 'Z' AND z->>'side' = 'L' AND z->>'worker_id' = w1::text;
  ASSERT (r->>'open')::int >= 1 AND (r->>'overdue')::int >= 1, 'w1 row counts the overdue case: ' || COALESCE(r::text, 'none');
  ASSERT r->>'worker_name' IS NOT NULL, 'w1 row carries the name';

  SELECT o INTO r FROM jsonb_array_elements(snap->'overdueProblems') o WHERE o->>'case_id' = c_mine::text;
  ASSERT r->>'worker_id' = w1::text AND r->>'worker_name' IS NOT NULL, 'the overdue list says who has it';

  SELECT * INTO after FROM public.worker_problem_load WHERE worker_id = w1;
  ASSERT after.assigned_live = COALESCE(before.assigned_live, 0) + 1, 'one more live problem for w1';
  ASSERT after.overdue_cases = COALESCE(before.overdue_cases, 0) + 1, 'and it is overdue';

  -- Taking the free one: it's w1's too (live, not overdue).
  INSERT INTO public.problem_case_assignments (case_id, worker_id, assigned_by) VALUES (c_free, w1, w1);
  SELECT * INTO after FROM public.worker_problem_load WHERE worker_id = w1;
  ASSERT after.assigned_live = COALESCE(before.assigned_live, 0) + 2 AND after.overdue_cases = COALESCE(before.overdue_cases, 0) + 1, 'two live, one overdue';
END $$;
