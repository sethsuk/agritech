-- Side 'N': the newer, younger section of zone A ("AN", e.g. AN3-12), surveyed alongside
-- AL/AR. 003 declared side as CHECK (side IN ('L','R')); editing 003 has no effect on an
-- already-migrated DB, so the check is replaced here. Re-runnable: does nothing once the
-- check already allows 'N'.
DO $$
DECLARE
  c RECORD;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.trees'::regclass AND contype = 'c' AND conname = 'trees_side_check'
      AND pg_get_constraintdef(oid) LIKE '%''N''%'
  ) THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'public.trees'::regclass AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%side%'
    LOOP
      EXECUTE format('ALTER TABLE public.trees DROP CONSTRAINT %I', c.conname);
    END LOOP;
    ALTER TABLE public.trees ADD CONSTRAINT trees_side_check CHECK (side IN ('L', 'R', 'N'));
  END IF;
END $$;
