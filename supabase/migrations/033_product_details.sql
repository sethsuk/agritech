-- Product details so a worker can find the right bottle on the shelf (farm request, 9 Dec
-- 2026: some workers can't read or translate the product names). Values are seed data
-- (supabase/seed/03_problems.sql); photos are static files (public/products, lib/productPhotos.ts).
-- Additive and re-runnable.

-- The farm register's groups: fertiliser / insecticide / fungicide / root rot, plus "other"
-- (its "จดแยกตามประเภท": hormones, stickers, water conditioner, dolomite).
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS product_group TEXT;
-- The bottle or bag as it looks on the shelf ("ขวดฉลากฟ้า" — blue-label bottle).
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS package_th TEXT;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS package_my TEXT;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS package_en TEXT;
-- The zone-spray kinds (lib/zoneSprayKinds.ts) the product belongs to: the zone spray form
-- lists these products first for the ticked kinds.
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS spray_kinds TEXT[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_group_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_group_check CHECK (product_group IN
      ('fertiliser', 'insecticide', 'fungicide', 'root_rot', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_spray_kinds_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_spray_kinds_check CHECK (spray_kinds <@ ARRAY
      ['hormone', 'insecticide', 'worm', 'fungicide', 'root_rot', 'flower_bud', 'fruit_enlarge', 'leafhopper']::TEXT[]);
  END IF;
END $$;
