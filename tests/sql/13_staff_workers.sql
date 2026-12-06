-- Every supervisor/owner has a workers row (027), so they can log field work like anyone.
DO $$
BEGIN
  ASSERT NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.role IN ('manager', 'owner') AND NOT EXISTS (SELECT 1 FROM public.workers w WHERE w.worker_id = u.id)
  ), 'a supervisor or owner has no workers row';
END $$;
