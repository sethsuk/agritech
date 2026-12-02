-- GPS accuracy (the phone's ± radius, metres), so presence allows for it instead of
-- flagging every imprecise fix as "too far from the tree":
--   task_logs.gps_accuracy_m       — the worker's fix when the log was submitted;
--   trees.location_accuracy_m      — the fix the tree's saved location was captured with
--                                    (managers must capture at ±10 m or better).
-- NULL = unknown (older rows). Re-runnable.
ALTER TABLE public.task_logs ADD COLUMN IF NOT EXISTS gps_accuracy_m NUMERIC(6,1);
ALTER TABLE public.trees ADD COLUMN IF NOT EXISTS location_accuracy_m NUMERIC(6,1);
