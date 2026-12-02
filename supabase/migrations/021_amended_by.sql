-- Who made a correction or void. A worker may amend their own record only on the day they
-- logged it; after that only staff can (014 lock_log_root). The amendment row keeps the
-- record's worker_id, so the record stays the worker's; amended_by names whoever made the
-- change (the worker, or a manager). NULL on original submissions. Re-runnable.
ALTER TABLE public.task_logs
  ADD COLUMN IF NOT EXISTS amended_by UUID REFERENCES public.users(id);
