-- Products (024): a product is verified only when complete, and changing what a worker
-- would be told to apply sends it back to unverified. Tree size classes by age.
DO $$
DECLARE
  v_by  uuid := (SELECT id FROM public.users ORDER BY created_at LIMIT 1);
  r     jsonb;
  p     public.products;
BEGIN
  INSERT INTO public.products (product_id, name, category, form)
  VALUES ('R901', 'test fungicide', 'fungicide', 'powder');

  -- Nothing filled in: refused, and the response says what's missing.
  r := public.verify_product('R901', v_by);
  ASSERT r->>'error' = 'product_incomplete', 'empty product verified: ' || r;
  ASSERT (r->>'missing_farm_rate')::boolean, 'missing farm rate not reported';
  ASSERT r->'missing_sizes' = '["small","medium","large"]'::jsonb, 'missing sizes: ' || (r->'missing_sizes');

  -- Rate but only two sizes: still refused, names the missing size.
  UPDATE public.products SET farm_rate = '40 g / 20 L' WHERE product_id = 'R901';
  INSERT INTO public.product_doses VALUES ('R901', 'small', 1, 'L of mix'), ('R901', 'medium', 2, 'L of mix');
  r := public.verify_product('R901', v_by);
  ASSERT r->>'error' = 'product_incomplete' AND r->'missing_sizes' = '["large"]'::jsonb, 'two sizes verified: ' || r;

  -- Complete: verified, with who and when.
  INSERT INTO public.product_doses VALUES ('R901', 'large', 3, 'L of mix');
  r := public.verify_product('R901', v_by);
  ASSERT r->>'error' IS NULL, 'complete product refused: ' || r;
  SELECT * INTO p FROM public.products WHERE product_id = 'R901';
  ASSERT p.status = 'verified' AND p.verified_by = v_by AND p.verified_at IS NOT NULL, 'not marked verified';

  -- Editing a note keeps it verified; editing the rate un-verifies it.
  UPDATE public.products SET notes = 'keep dry' WHERE product_id = 'R901';
  ASSERT (SELECT status FROM public.products WHERE product_id = 'R901') = 'verified', 'note edit un-verified';
  UPDATE public.products SET farm_rate = '50 g / 20 L' WHERE product_id = 'R901';
  SELECT * INTO p FROM public.products WHERE product_id = 'R901';
  ASSERT p.status = 'unverified' AND p.verified_by IS NULL AND p.verified_at IS NULL, 'rate edit kept it verified';

  -- Re-verify, then changing a dose un-verifies it too.
  r := public.verify_product('R901', v_by);
  ASSERT r->>'error' IS NULL, 're-verify refused: ' || r;
  UPDATE public.product_doses SET amount = 4 WHERE product_id = 'R901' AND size_class = 'large';
  ASSERT (SELECT status FROM public.products WHERE product_id = 'R901') = 'unverified', 'dose edit kept it verified';

  -- A dose removed from a verified product: un-verified, and verify names the gap.
  r := public.verify_product('R901', v_by);
  DELETE FROM public.product_doses WHERE product_id = 'R901' AND size_class = 'small';
  ASSERT (SELECT status FROM public.products WHERE product_id = 'R901') = 'unverified', 'dose delete kept it verified';

  -- The table itself refuses a verified product without a rate or a verifier.
  BEGIN
    INSERT INTO public.products (product_id, name, category, form, status)
    VALUES ('R902', 'bad', 'fertilizer', 'granule', 'verified');
    ASSERT false, 'verified product without rate/verifier was inserted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Retired products can't be verified; unknown ones are not_found.
  UPDATE public.products SET status = 'retired' WHERE product_id = 'R901';
  ASSERT public.verify_product('R901', v_by)->>'error' = 'product_retired', 'retired product verified';
  ASSERT public.verify_product('R999', v_by)->>'error' = 'not_found', 'unknown product not reported';

  -- Register numbers are R + 3 digits.
  BEGIN
    INSERT INTO public.products (product_id, name, category, form) VALUES ('#46', 'x', 'other', 'liquid');
    ASSERT false, 'malformed product_id accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Size classes: whole years since planting; boundaries 4 and 7.
  ASSERT public.tree_size_class_for('2026-01-01', '2026-12-04') = 'small',  'planted this year';
  ASSERT public.tree_size_class_for('2023-01-01', '2026-12-04') = 'small',  '3 years';
  ASSERT public.tree_size_class_for('2022-01-01', '2026-12-04') = 'medium', '4 years';
  ASSERT public.tree_size_class_for('2020-01-01', '2026-12-04') = 'medium', '6 years';
  ASSERT public.tree_size_class_for('2019-01-01', '2026-12-04') = 'large',  '7 years';

  -- Server-only RPC; signed-in users can read the tables but not call verify.
  ASSERT NOT has_function_privilege('authenticated', 'public.verify_product(text, uuid)', 'EXECUTE'), 'users can call verify_product';
  ASSERT NOT has_function_privilege('anon', 'public.verify_product(text, uuid)', 'EXECUTE'), 'anon can call verify_product';
END $$;
