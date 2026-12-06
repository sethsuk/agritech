-- Zones without a side (Dec 2026): zone D's trees are coded "D1-1" — a zone letter, then
-- row-position, with no L/R/N half. They are stored with side = '' (empty string, not NULL,
-- so every zone/side join, group and unique key keeps working unchanged).
-- Also: planted_date becomes optional — new zones arrive from the survey with no age, and
-- the owner's rule is never to guess (it stays blank until the farm sends it).
-- Re-runnable.
-- (020 leaves this check alone: it only acts while the check lacks 'N'.)
DO $$
DECLARE c TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.trees'::regclass AND contype = 'c' AND conname = 'trees_side_check'
      AND pg_get_constraintdef(oid) LIKE '%''''::text%'
  ) THEN
    RETURN;
  END IF;
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.trees'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%side%'
  LOOP
    EXECUTE format('ALTER TABLE public.trees DROP CONSTRAINT %I', c);
  END LOOP;
  ALTER TABLE public.trees ADD CONSTRAINT trees_side_check CHECK (side IN ('L', 'R', 'N', ''));
END $$;

ALTER TABLE public.trees ALTER COLUMN planted_date DROP NOT NULL;
