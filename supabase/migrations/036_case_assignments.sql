-- Assign a whole problem case to one worker instead of one worker per to-do (owner, Dec
-- 2026). The table is in 024 (the 025 view reads it); this moves the old per-to-do
-- assignments (`todo_assignments` keys 'case:<case_id>:<step>') over, then removes them.
-- Re-runnable: once they're gone there is nothing to move, and an assignment a supervisor
-- later changed or removed is never brought back.
--
-- A case whose to-dos went to several workers is left unassigned (none live on prod at the
-- time; the supervisor picks one). Zone watering keys ('zone:…') stay in todo_assignments.
INSERT INTO public.problem_case_assignments (case_id, worker_id, assigned_by, assigned_at)
SELECT c.case_id, (array_agg(a.worker_id))[1], (array_agg(a.assigned_by ORDER BY a.assigned_at DESC))[1], MAX(a.assigned_at)
FROM public.todo_assignments a
JOIN public.problem_cases c ON c.case_id::text = split_part(a.todo_key, ':', 2)
JOIN public.workers w ON w.worker_id = a.worker_id
WHERE a.todo_key LIKE 'case:%'
GROUP BY c.case_id
HAVING COUNT(DISTINCT a.worker_id) = 1
ON CONFLICT (case_id) DO NOTHING;

DELETE FROM public.todo_assignments WHERE todo_key LIKE 'case:%';
