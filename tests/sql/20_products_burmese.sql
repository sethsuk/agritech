-- Every active product has a Burmese name (farm request, 9 Dec 2026): not the English
-- fallback, and containing Myanmar script (U+1000–U+109F).
DO $$
DECLARE missing TEXT;
BEGIN
  SELECT string_agg(product_id, ', ') INTO missing FROM products
  WHERE active AND (name_my = name_en OR name_my !~ '[က-႟]');
  ASSERT missing IS NULL, 'products without a Burmese name: ' || missing;
END $$;
