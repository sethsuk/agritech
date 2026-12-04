-- Products: the farm's register of fertilisers, fungicides, insecticides and bio-products,
-- with the per-tree dose by tree size. Treatment plan steps (025) point at these.
-- Design: docs/features/tree-cases-and-care-plans.md. Additive and re-runnable.
--
-- A product is 'unverified' until the farm confirms its own rate and a dose for every tree
-- size; only a 'verified' product may ever be prescribed to a worker (master-data rule S02).
-- Changing a verified product's rate or doses sends it back to 'unverified', so a changed
-- rate is always re-checked by a person.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'product_category' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.product_category AS ENUM
      ('fertilizer', 'fungicide', 'insecticide', 'bio', 'soil_amendment', 'other');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'product_form' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.product_form AS ENUM ('powder', 'liquid', 'granule', 'flake');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'product_status' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.product_status AS ENUM ('unverified', 'verified', 'retired');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tree_size_class' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.tree_size_class AS ENUM ('small', 'medium', 'large');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.products (
  -- The farm register number, zero-padded: register #46 → 'R046'. Stable, never reused.
  product_id       TEXT PRIMARY KEY CHECK (product_id ~ '^R[0-9]{3}$'),
  name             TEXT NOT NULL,            -- as on the farm's register (Thai brand name)
  generic_name     TEXT,                     -- active ingredient / formula
  category         public.product_category NOT NULL,
  form             public.product_form NOT NULL,
  label_rate       TEXT,                     -- reference only, never shown as an instruction
  farm_rate        TEXT,                     -- the farm's own mix, e.g. '40 g / 20 L'
  measure_hint     TEXT,                     -- '≈ 3 ช้อนแกง', so workers need no scale
  mixing_method    TEXT,
  interval_days    INTEGER CHECK (interval_days > 0),     -- min days between uses on one tree
  max_applications INTEGER CHECK (max_applications > 0),  -- NULL = no limit
  phi_days         INTEGER CHECK (phi_days >= 0),         -- pre-harvest interval
  rei_hours        INTEGER CHECK (rei_hours >= 0),        -- re-entry interval
  group_code       TEXT,                     -- FRAC/IRAC group, for rotation rules later
  status           public.product_status NOT NULL DEFAULT 'unverified',
  verified_by      UUID REFERENCES public.users(id),
  verified_at      TIMESTAMPTZ,
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- 'verified' always names who verified it and when, and has the farm's rate.
  CONSTRAINT products_verified_complete CHECK (
    status <> 'verified'
    OR (farm_rate IS NOT NULL AND btrim(farm_rate) <> '' AND verified_by IS NOT NULL AND verified_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_products_status ON public.products (status);
CREATE INDEX IF NOT EXISTS idx_products_verified_by ON public.products (verified_by);

CREATE TABLE IF NOT EXISTS public.product_doses (
  product_id  TEXT NOT NULL REFERENCES public.products(product_id) ON DELETE CASCADE,
  size_class  public.tree_size_class NOT NULL,
  amount      NUMERIC NOT NULL CHECK (amount > 0),
  unit        TEXT NOT NULL CHECK (btrim(unit) <> ''),   -- 'L of mix' | 'kg' | 'g'
  PRIMARY KEY (product_id, size_class)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_products_updated_at') THEN
    CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.products
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Changing what a worker would be told to apply un-verifies the product.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.products_unverify_on_rate_change()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  -- verify_product sets status, verified_by and verified_at together; any other change to
  -- the rate of a verified product drops it back to unverified.
  IF OLD.status = 'verified' AND NEW.status = 'verified'
     AND NEW.verified_at IS NOT DISTINCT FROM OLD.verified_at
     AND (NEW.farm_rate     IS DISTINCT FROM OLD.farm_rate
       OR NEW.measure_hint  IS DISTINCT FROM OLD.measure_hint
       OR NEW.mixing_method IS DISTINCT FROM OLD.mixing_method) THEN
    NEW.status := 'unverified';
    NEW.verified_by := NULL;
    NEW.verified_at := NULL;
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.product_doses_unverify()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.products
     SET status = 'unverified', verified_by = NULL, verified_at = NULL
   WHERE product_id = COALESCE(NEW.product_id, OLD.product_id) AND status = 'verified';
  RETURN NULL;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_products_unverify') THEN
    CREATE TRIGGER trg_products_unverify BEFORE UPDATE ON public.products
      FOR EACH ROW EXECUTE FUNCTION public.products_unverify_on_rate_change();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_product_doses_unverify') THEN
    CREATE TRIGGER trg_product_doses_unverify AFTER INSERT OR UPDATE OR DELETE ON public.product_doses
      FOR EACH ROW EXECUTE FUNCTION public.product_doses_unverify();
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- verify_product — a manager confirms the farm's rate and doses. Refuses an incomplete
-- product (no farm rate, or a missing size) and a retired one. Error codes, never raises.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_product(p_product TEXT, p_by UUID)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v public.products;
  v_missing TEXT[];
BEGIN
  SELECT * INTO v FROM public.products WHERE product_id = p_product FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  IF v.status = 'retired' THEN
    RETURN jsonb_build_object('error', 'product_retired');
  END IF;

  SELECT array_agg(s::text ORDER BY s) INTO v_missing
  FROM unnest(enum_range(NULL::public.tree_size_class)) s
  WHERE NOT EXISTS (SELECT 1 FROM public.product_doses d WHERE d.product_id = p_product AND d.size_class = s);

  IF v.farm_rate IS NULL OR btrim(v.farm_rate) = '' OR v_missing IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'product_incomplete',
      'missing_farm_rate', v.farm_rate IS NULL OR btrim(v.farm_rate) = '',
      'missing_sizes', COALESCE(to_jsonb(v_missing), '[]'::jsonb));
  END IF;

  UPDATE public.products
     SET status = 'verified', verified_by = p_by, verified_at = NOW()
   WHERE product_id = p_product;
  RETURN jsonb_build_object('product_id', p_product);
END
$$;

-- ---------------------------------------------------------------------------------
-- tree_size_class_for — small / medium / large from the tree's age on a given day.
-- Age is whole years since planting (planted_date is 1 Jan of the planting year, so this
-- matches the survey's age column). Defaults from the farm's sign-off workbook, pending
-- confirmation (T-043): small 0–3 years, medium 4–6, large 7+. To change them, replace
-- this function in a new migration — it's the one definition used everywhere.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tree_size_class_for(p_planted DATE, p_on DATE)
RETURNS public.tree_size_class LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN date_part('year', age(p_on, p_planted)) >= 7 THEN 'large'::public.tree_size_class
    WHEN date_part('year', age(p_on, p_planted)) >= 4 THEN 'medium'::public.tree_size_class
    ELSE 'small'::public.tree_size_class
  END
$$;

-- Write RPCs are server-only (API routes call them with the service role).
REVOKE EXECUTE ON FUNCTION public.verify_product(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.products_unverify_on_rate_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.product_doses_unverify() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------
-- RLS — defense in depth (the app reads and writes through the service role): any
-- signed-in user may read products and doses (workers see them on to-dos); only staff
-- may write.
-- ---------------------------------------------------------------------------------
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_doses ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'products' AND policyname = 'products_read') THEN
    CREATE POLICY products_read ON public.products FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'products' AND policyname = 'products_write_staff') THEN
    CREATE POLICY products_write_staff ON public.products FOR ALL TO authenticated
      USING ((select public.is_manager()) OR (select public.is_owner()))
      WITH CHECK ((select public.is_manager()) OR (select public.is_owner()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'product_doses' AND policyname = 'product_doses_read') THEN
    CREATE POLICY product_doses_read ON public.product_doses FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'product_doses' AND policyname = 'product_doses_write_staff') THEN
    CREATE POLICY product_doses_write_staff ON public.product_doses FOR ALL TO authenticated
      USING ((select public.is_manager()) OR (select public.is_owner()))
      WITH CHECK ((select public.is_manager()) OR (select public.is_owner()));
  END IF;
END $$;
