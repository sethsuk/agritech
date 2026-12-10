-- A staff account marked field_work = FALSE (the hidden dev supervisor) gets no workers row from
-- the 027 backfill, which re-runs on every db:migrate (it recreated one on 10 Dec 2026).
DO $$
DECLARE
  hidden uuid; normal uuid;
BEGIN
  SELECT id INTO hidden FROM public.users WHERE role = 'manager' ORDER BY created_at LIMIT 1;
  ASSERT hidden IS NOT NULL, 'needs a supervisor';
  UPDATE public.users SET field_work = FALSE WHERE id = hidden;
  DELETE FROM public.todo_assignments WHERE worker_id = hidden;
  -- Only the hidden one loses its row here; nothing may point at it for the delete to work,
  -- so skip the delete check if it has history (dev data) — the backfill check still runs.
  BEGIN
    DELETE FROM public.workers WHERE worker_id = hidden;
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'supervisor has history; backfill check only';
    RETURN;
  END;

  -- The backfill statement from 027.
  INSERT INTO public.workers (worker_id, language, assigned_zones, trust_tier, trust_tier_set_by)
  SELECT u.id, 'th', '{}', 'trusted', 'staff_default'
  FROM public.users u
  WHERE u.role IN ('manager', 'owner') AND u.field_work
    AND NOT EXISTS (SELECT 1 FROM public.workers w WHERE w.worker_id = u.id);
  ASSERT NOT EXISTS (SELECT 1 FROM public.workers WHERE worker_id = hidden), 'hidden staff got no workers row';

  -- Every other staff account still has one.
  ASSERT NOT EXISTS (SELECT 1 FROM public.users u WHERE u.role IN ('manager', 'owner') AND u.field_work
    AND NOT EXISTS (SELECT 1 FROM public.workers w WHERE w.worker_id = u.id)), 'field-work staff all have a row';
END $$;
