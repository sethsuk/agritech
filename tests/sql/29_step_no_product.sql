-- 040: plan steps that use no product (owner, 21 Dec 2026). Hands-on treat steps and the
-- post-harvest check/assess steps have no product picker; the seed flags must stay coherent.
DO $$
DECLARE bad text[];
BEGIN
  -- A no-product step never suggests products (the chips would ask for what the form can't record).
  SELECT array_agg(step_id) INTO bad FROM public.problem_steps
   WHERE active AND no_product AND cardinality(suggested_products) > 0;
  ASSERT bad IS NULL, 'no-product steps suggest products: ' || COALESCE(bad::text, '');
  -- Only treat steps carry the flag (a check form has no product picker anyway).
  SELECT array_agg(step_id) INTO bad FROM public.problem_steps WHERE active AND no_product AND kind <> 'treat';
  ASSERT bad IS NULL, 'flag on non-treat steps: ' || COALESCE(bad::text, '');
  -- Owner's calls: root/base rot day 0 lose the picker; the three steps that need a product
  -- the register lacks keep it until the farm names one.
  ASSERT (SELECT bool_and(no_product) FROM public.problem_steps WHERE step_id IN ('root_rot_w1', 'base_rot_w1')),
    'rot day-0 steps are hands-on';
  ASSERT NOT (SELECT bool_or(no_product) FROM public.problem_steps WHERE step_id IN ('root_rot_w4', 'scale_d0b', 'soil_alkaline_w2')),
    'steps waiting for a register product keep the picker';
  ASSERT (SELECT count(*) FROM public.problem_steps WHERE active AND no_product) = 13, '13 hands-on problem steps (sunburn_d0b joined sunburn_d0, T-107)';

  -- Care plan: only steps on the shared care_task form, and the feeding steps keep the picker.
  SELECT array_agg(step_id) INTO bad FROM public.care_plan_steps WHERE active AND no_product AND task_def_id <> 'care_task_v1';
  ASSERT bad IS NULL, 'flag on a care step without a product picker: ' || COALESCE(bad::text, '');
  ASSERT NOT (SELECT bool_or(no_product) FROM public.care_plan_steps WHERE step_id IN ('PH-05', 'PH-07', 'PH-11', 'PH-13')),
    'feeding steps keep the picker';
  ASSERT (SELECT count(*) FROM public.care_plan_steps WHERE active AND no_product) = 8, '8 care check/hands-on steps';
END $$;
