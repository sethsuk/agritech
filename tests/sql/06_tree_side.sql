-- Tree sides (003 + 020): L, R and the newer N section are accepted, anything else is not.
DO $$
BEGIN
  INSERT INTO public.trees (tree_id, qr_code, lat, long, zone, side, row_num, position, planted_date, variety)
  VALUES ('ZN1-1', 'QR_ZN1-1_v1', 18.75, 98.95, 'Z', 'N', 1, 1, '2020-01-01', 'Monthong');

  BEGIN
    INSERT INTO public.trees (tree_id, qr_code, lat, long, zone, side, row_num, position, planted_date, variety)
    VALUES ('ZX1-1', 'QR_ZX1-1_v1', 18.75, 98.95, 'Z', 'X', 1, 1, '2020-01-01', 'Monthong');
    ASSERT false, 'side X was accepted';
  EXCEPTION WHEN check_violation THEN
    NULL; -- expected
  END;
END $$;
