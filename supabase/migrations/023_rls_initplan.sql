-- Supabase performance advisor (auth_rls_initplan): a policy calling auth.uid() directly
-- re-evaluates it for EVERY row; wrapped as (select auth.uid()) it's evaluated once per
-- query. Same rules, just cheaper. Re-runnable (ALTER POLICY … USING replaces the
-- expression; the roles set by 018 are untouched). Runs after 016, which (re)creates
-- the rollup policies.
ALTER POLICY users_read_own       ON public.users       USING (id = (select auth.uid()));
ALTER POLICY workers_read_own     ON public.workers     USING (worker_id = (select auth.uid()));
ALTER POLICY assignments_read_own ON public.assignments USING (worker_id = (select auth.uid()));
ALTER POLICY task_logs_read_own   ON public.task_logs   USING (worker_id = (select auth.uid()));
ALTER POLICY dlc_read ON public.daily_log_counts
  USING ((select public.is_manager()) OR (select public.is_owner()) OR worker_id = (select auth.uid()));
ALTER POLICY df_read ON public.daily_fruit
  USING ((select public.is_manager()) OR (select public.is_owner()) OR worker_id = (select auth.uid()));

-- Unindexed foreign key (advisor): task_logs.task_def_id → task_definitions.
CREATE INDEX IF NOT EXISTS idx_task_logs_task_def ON public.task_logs (task_def_id);
