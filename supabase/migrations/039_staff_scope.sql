-- 039 — zone supervisors and their teams (owner, Dec 2026). Re-runnable.
--
-- users.zone_sides: the zone sides (zoneKey: 'AL', 'AR', 'D', 'EL', …) a supervisor
-- (role `manager`) looks after. Every supervisor screen and API is limited to them
-- (lib/auth/scope.ts; dashboard_snapshot / fruit_by_grade / log_total take p_sides).
-- NULL or empty for a supervisor = sees nothing until set; ignored for admins and owners,
-- who always see the whole farm.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS zone_sides TEXT[];

-- workers.supervisor_id: the worker's team. A supervisor sees and assigns only their own
-- team; workers still help anywhere (scan any tree, do or take any problem).
ALTER TABLE public.workers ADD COLUMN IF NOT EXISTS supervisor_id UUID
  REFERENCES public.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS workers_supervisor_idx ON public.workers (supervisor_id);

-- RLS (defence in depth only — every route uses the service-role client): an admin gets
-- what a supervisor gets. 011 created is_manager(); 018 pinned its search_path, which a
-- CREATE OR REPLACE resets, so pin it again here.
CREATE OR REPLACE FUNCTION public.is_manager()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public, pg_temp AS $$
  SELECT public.current_user_role() IN ('manager', 'admin');
$$;
REVOKE EXECUTE ON FUNCTION public.is_manager() FROM PUBLIC, anon;
