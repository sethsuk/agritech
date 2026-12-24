-- 043 — RLS policies only ever allow reading (audit, Dec 2026).
--
-- 011 gave supervisors (is_manager(), which covers admins since 039) write policies on trees,
-- task_definitions, workers, assignments and alerts. The app never uses them: every write goes
-- through an API route with the service-role client, after the route's own checks — zone scope,
-- who may edit whom, never resolving your own fraud alert. But the anon key is public and a
-- signed-in user's token is readable by the browser, so a supervisor could call the database
-- API directly and, say, set a task's minimum time to 0, mark themselves trusted, or edit trees
-- outside their zones. Dropping the policies leaves RLS refusing every write by a signed-in
-- user; the service role (the app) is unaffected. tests/sql/05 keeps them from coming back.
DROP POLICY IF EXISTS workers_update_by_manager ON public.workers;
DROP POLICY IF EXISTS trees_write_by_manager ON public.trees;
DROP POLICY IF EXISTS task_defs_write_by_manager ON public.task_definitions;
DROP POLICY IF EXISTS assignments_write_by_manager ON public.assignments;
DROP POLICY IF EXISTS alerts_update_by_manager ON public.alerts;
