-- 038 — the "admin" level (owner, Dec 2026): between a supervisor (role `manager`) and the
-- owner. Admins see the whole farm and manage supervisors and workers; only owners manage
-- admins. A new enum value can't be used in the transaction that adds it, so this file
-- holds nothing else (scripts/migrate.ts runs each file as one transaction); 039 and later
-- may use it. Re-runnable: IF NOT EXISTS. Fresh databases already have it from 001.
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'admin' BEFORE 'owner';
