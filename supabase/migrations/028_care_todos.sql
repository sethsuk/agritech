-- care_todos — what each tree needs, derived on read from live cases × the steps of their
-- pinned plan version × the logs already submitted. Nothing is stored: a log ticks a to-do
-- off, a void puts it back, resolving the case removes them all. Design:
-- docs/features/tree-cases-and-care-plans.md. Re-runnable (CREATE OR REPLACE).
--
-- One row per step occurrence that is not done and due on or before today + 7 (Bangkok):
--   due_on          anchor date (case opened, Bangkok) + offset_day + occurrence × repeat_every_days
--   state           overdue (before today) · due (today) · upcoming (within 7 days)
--   occurrence      0 for a one-off step; 0..repeat_count for a repeating one (open-ended
--                   repeats are generated only up to today + 7)
--   blocked_reason  'no_product'          an apply step with no product in the plan yet
--                   'product_unverified'  none of its products is verified (master rule S02)
--                   'awaiting_approval'   approval_required — no approval flow exists yet, so
--                                         such steps stay blocked (farm decision T-042)
--                   NULL                  the worker can do it now
--   products        for apply steps: [{product_id, name, status, rank, farm_rate, measure_hint,
--                   dose_amount, dose_unit}] — dose for this tree's size class today
-- "Done" = a live (root, not voided) log for that (case, step, occurrence) — the same rule as
-- effective_case_logs, written against task_logs directly so it uses idx_task_logs_case_step.

CREATE OR REPLACE VIEW public.care_todos WITH (security_invoker = true) AS
WITH today AS (
  SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date AS d
),
live AS (
  SELECT c.case_id, c.tree_id, c.problem_code, c.status AS case_status, c.plan_id, c.plan_version,
         (c.opened_at AT TIME ZONE 'Asia/Bangkok')::date AS anchor_date,
         t.zone, t.side, t.row_num, t.position,
         public.tree_size_class_for(t.planted_date, (SELECT d FROM today)) AS size_class
  FROM public.cases c
  JOIN public.trees t ON t.tree_id = c.tree_id AND t.status = 'active'
  WHERE c.status IN ('open', 'closure_proposed')
),
occ AS (
  SELECT l.*, s.step_id, s.step_code, s.kind, s.offset_day, s.repeat_every_days,
         s.action_th, s.action_my, s.action_en, s.photo_required, s.approval_required,
         o.n AS occurrence,
         l.anchor_date + s.offset_day + o.n * COALESCE(s.repeat_every_days, 0) AS due_on
  FROM live l
  JOIN public.plan_steps s ON s.plan_id = l.plan_id AND s.version = l.plan_version
  CROSS JOIN LATERAL generate_series(
    0,
    CASE
      WHEN s.repeat_every_days IS NULL THEN 0
      WHEN s.repeat_count IS NOT NULL THEN s.repeat_count
      -- open-ended: every occurrence due up to today + 7
      ELSE GREATEST(0, ((SELECT d FROM today) + 7 - (l.anchor_date + s.offset_day)) / s.repeat_every_days)
    END
  ) AS o(n)
)
SELECT
  o.tree_id, o.zone, o.side, o.row_num, o.position,
  o.case_id, o.problem_code, o.case_status, o.plan_id, o.plan_version,
  o.step_id, o.step_code, o.kind, o.occurrence,
  o.action_th, o.action_my, o.action_en, o.photo_required, o.approval_required,
  o.due_on,
  CASE WHEN o.due_on < (SELECT d FROM today) THEN 'overdue'
       WHEN o.due_on = (SELECT d FROM today) THEN 'due'
       ELSE 'upcoming' END AS state,
  o.size_class,
  CASE
    WHEN o.approval_required THEN 'awaiting_approval'
    WHEN o.kind = 'apply' AND p.products IS NULL THEN 'no_product'
    WHEN o.kind = 'apply' AND NOT p.any_verified THEN 'product_unverified'
  END AS blocked_reason,
  COALESCE(p.products, '[]'::jsonb) AS products
FROM occ o
LEFT JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object(
           'product_id', pr.product_id, 'name', pr.name, 'status', pr.status, 'rank', sp.rank,
           'farm_rate', pr.farm_rate, 'measure_hint', pr.measure_hint,
           'dose_amount', d.amount, 'dose_unit', d.unit) ORDER BY sp.rank) AS products,
         bool_or(pr.status = 'verified') AS any_verified
  FROM public.plan_step_products sp
  JOIN public.products pr ON pr.product_id = sp.product_id
  LEFT JOIN public.product_doses d ON d.product_id = pr.product_id AND d.size_class = o.size_class
  WHERE sp.step_id = o.step_id AND pr.status <> 'retired'
) p ON o.kind = 'apply'
WHERE o.due_on <= (SELECT d FROM today) + 7
  AND NOT EXISTS (
    SELECT 1 FROM public.task_logs lg
    WHERE lg.case_id = o.case_id AND lg.step_id = o.step_id AND lg.occurrence = o.occurrence
      AND lg.correction_of_log_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.task_logs v
                      WHERE v.correction_of_log_id = lg.log_id AND v.correction_type = 'void')
  );
