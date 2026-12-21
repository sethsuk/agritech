-- The farm's product register is in (58 products, Dec 2026, + R59–R62 added 21 Dec), each with its group, and the
-- zone-spray kind mapping only uses real kinds (the check constraint) and covers the kinds
-- the farm sprays most.
DO $$
DECLARE n INT; bad TEXT;
BEGIN
  SELECT count(*) INTO n FROM products WHERE active;
  ASSERT n = 62, 'expected 62 active products, got ' || n;
  SELECT string_agg(product_id, ', ') INTO bad FROM products WHERE active AND product_group IS NULL;
  ASSERT bad IS NULL, 'products without a group: ' || bad;
  -- Every spray kind has at least one product listed.
  SELECT string_agg(k, ', ') INTO bad FROM unnest(ARRAY['hormone','insecticide','worm','fungicide','root_rot','flower_bud','fruit_enlarge','leafhopper']) k
  WHERE NOT EXISTS (SELECT 1 FROM products WHERE active AND k = ANY(spray_kinds));
  ASSERT bad IS NULL, 'spray kinds with no products: ' || bad;
  -- A made-up kind is refused.
  BEGIN
    UPDATE products SET spray_kinds = '{made_up}' WHERE product_id = 'R46';
    ASSERT FALSE, 'made-up spray kind was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
