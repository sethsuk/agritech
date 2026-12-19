-- Supervisors (role `manager`), admins and the owner can do field work too — scan trees, log tasks,
-- see /today. Every log needs a workers row (task_logs.worker_id → workers), so give every
-- staff account one. Re-runnable; existing rows are left alone. New supervisors get theirs
-- from the create-supervisor route (app/api/owner/managers).
--   trust_tier 'trusted': supervisors are the ones who review others' flagged logs.
-- users.field_work = FALSE marks a staff account that must NOT get one (no workers row =
-- in no worker list or assign picker). Without it this backfill, which re-runs on every
-- db:migrate, recreated such a row (10 Dec 2026). Staff = any role but 'worker' (supervisor,
-- admin, owner) — written that way so this file never names 'admin', which 038 adds later.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS field_work BOOLEAN NOT NULL DEFAULT TRUE;

INSERT INTO public.workers (worker_id, language, assigned_zones, trust_tier, trust_tier_set_by)
SELECT u.id, 'th', '{}', 'trusted', 'staff_default'
FROM public.users u
WHERE u.role <> 'worker' AND u.field_work
  AND NOT EXISTS (SELECT 1 FROM public.workers w WHERE w.worker_id = u.id);
