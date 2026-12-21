-- 040: plan steps that use no product (owner, 21 Dec 2026).
-- A hands-on treat step (cut out branches, check roots and drainage, shade netting…) and the
-- post-harvest plan's check/assess steps showed a product picker that confused workers (and
-- the treat form's was required). `no_product` hides it: start-log tells the form, and
-- submit-log / corrections validate without it (lib/server/stepProducts.ts). Set in seeds
-- 03 and 05. Additive and re-runnable.
ALTER TABLE public.problem_steps   ADD COLUMN IF NOT EXISTS no_product BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.care_plan_steps ADD COLUMN IF NOT EXISTS no_product BOOLEAN NOT NULL DEFAULT FALSE;
