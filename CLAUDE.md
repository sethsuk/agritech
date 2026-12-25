# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Mobile-first Next.js app for a Thai durian farm (ระบบบริหารสวนทุเรียน). Workers scan a QR code on a
tree and fill out task forms (watering, fertiliser, pest inspection, bloom logging, fruit count,
harvest).
Managers see a dashboard with alerts, worker reliability metrics, and tree health. UI strings are
mostly Thai; data model and code are English.

## Commands

```bash
npm run dev             # http://localhost:3000
npm run dev:test        # dev server with SKIP_VALIDATION=true (bypasses GPS/QR/timing checks)
npm run dev:https       # self-signed HTTPS — needed to test camera/QR scan on a phone
npm run build
npm run lint            # ESLint 9 flat config (eslint.config.mjs) — `next lint` is deprecated
npm run test:unit       # Vitest: lib/time, validation (incl. presence/timing), labels, PINs
npm run test:sql        # RPC/view tests in rolled-back transactions + a two-connection race test

npm run db:migrate      # runs supabase/migrations/*.sql in order via scripts/migrate.ts, then seeds task_definitions
npm run db:seed:trees   # empty DB only: inserts zone A's 578 trees (AL, AR, AN) from data/trees_zone_a.csv
npm run trees:sync      # dry run: diff every zone that has a data/trees_*.csv vs the DB; `-- --apply` writes it (ENV_FILE for prod)
npm run qr:labels       # printable QR label PDFs per section → qr-labels/ (gitignored); `-- --sections D,EL` for some, `-- --sample AL1-1` for one
npx tsx scripts/normalize-tree-sheet.ts "<sheet export>.csv"   # field team's wide sheet → data/trees_zone_a.csv
tsx scripts/seed-users.ts   # creates/repairs the 5 dummy accounts (owner, manager, 3 workers)
npm run setup:storage   # creates the `task-photos` Supabase Storage bucket
ENV_FILE=.env.prod npm run seed:demo   # test_ accounts (random creds, printed once) + ~4 weeks of sample logs
ENV_FILE=.env.prod npm run seed:demo -- --reset --remove-accounts   # remove ALL test_ data before real use
ALLOW_DB_RESET=true npm run db:reset:dev   # DEV ONLY: wipe public schema → migrate → both seeds

npm run db:local        # local Supabase in Docker for the tests: start → .env.e2e.local → migrate → seeds (`-- --reset` wipes first)
npm run test:sql:local  # SQL tests against it (~2 s)
npm run test:e2e:local  # full e2e against it; `E2E_DB=local` works with any playwright command below
npm run db:local:stop   # stop the containers (data kept)

npm run test:e2e        # full suite before merging: starts `dev:test`, runs desktop + Pixel 7 + iPhone 14
npm run test:e2e:smoke  # FIRST (~3 min): one login per role + the main flows — catches a broken login/landing before a long run
npm run test:e2e:quick  # while working: desktop + Pixel only (iPhone is ~40% of the tests; run the full suite at merge)
npx playwright test --project=pixel tests/e2e/bug-02-sets.spec.ts   # one spec, one device
```

`db:migrate` connects directly via `DATABASE_URL` (pg) and is re-runnable — it skips statements
that fail with "already exists" (and prints the message, because a name clash with a *different*
object also says "already exists"). `db:push` / `db:reset` (Supabase CLI) exist as package.json
scripts but the project's actual workflow is the custom `scripts/migrate.ts` runner.

Because table migrations are skipped once their objects exist, **editing an existing table migration
has no effect on an already-migrated DB** — use `db:reset:dev` (drops the app's tables, views,
functions and types, then re-runs migrate + both seeds). Views and functions (`013`, `014`) use
`CREATE OR REPLACE`, so re-running `db:migrate` does pick up edits to those. `seed-users.ts` is
idempotent and handles the fact that `auth.users` survives a public-schema wipe: it looks up the
existing auth user by email and re-upserts its profile rows *and password*.

**SQL tests** (`tests/sql/NN_*.sql`) run after `tests/sql/_prelude.sql` inside `BEGIN … ROLLBACK`
against the dev DB and assert with plpgsql `ASSERT`; the prelude gives a throwaway tree and
`pg_temp.submit/correct/void` helpers with explicit time offsets (`now()` is frozen inside a
transaction). Domain rules belong here — far cheaper than e2e. `scripts/test-sql.ts` also runs a
concurrency test that needs real commits (it cleans up its own zone-Z tree).

**Local test database (`npm run db:local`, T-104).** Supabase's CLI runs the stack in Docker
(Postgres 17, auth, data API, storage; `supabase/config.jsonc` — CLI migrations/seeds off, our
`scripts/migrate.ts` applies them; ES256 signing key like the hosted projects, gitignored).
`.env.e2e.local` is `.env.local` with the four Supabase settings pointed at it; `ENV_FILE` picks
the env file for every script, and `E2E_DB=local` makes Playwright use it on port 3100 with its own
build folder (`.next-e2e/`), so it runs beside `npm run dev`. **Prefer it for SQL and e2e runs**:
the dev project is on the free tier, whose CPU is throttled after heavy use (Dec 2026: ~9× slower
after a few full runs; whole runs failed on timeouts). Use the dev project to check something
hosted-specific (auth settings, storage policies, a real deploy).

**E2E tests** (`tests/e2e/`) run against the dev Supabase project in `.env.local` (or the local
stack, above) — not an isolated DB — with `workers: 1`. The `bug-*.spec.ts` files run on phone emulation; the rest on desktop.
Specs create their own trees in the e2e-only zone `Z` (`helpers.freshTree()`) and accounts with an
`e2e_` username prefix; `global-teardown.ts` deletes both and everything they logged. UI text in
tests comes from the dictionary (`th("key")`), not hardcoded Thai. `loginWith()` pins the UI to
Thai, because a worker's first sign-in otherwise switches to the language their manager set.
`playwright.config.ts`, `test:sql` and `db:reset:dev` refuse to start if their env file (`.env.local`,
or `ENV_FILE`) points at the same Supabase project or database as `.env.prod` (`scripts/devDbGuard.ts`). Run order: smoke → quick → full. `test:e2e` and `:quick` stop after 5 failures (`--max-failures`)
— a widespread break shouldn't fail every test one 90 s timeout at a time; run one spec without
the flag to see all its failures. Don't re-run iPhone specs on their own against a fresh dev
server: each page's first compile pushes a hot-reload to the open tab, WebKit fails to fetch
it, Next reloads the page, and the spec's next `page.goto` dies "interrupted by another
navigation" (Dec 2026). Run `--project=pixel --project=iphone` together (Pixel builds the
pages first), as the full suite does. Judge a run by Playwright's own exit code — piping it through `tail` hides failures (a `bug-14` failure slipped through that way). A production build (`next build` + `next start`)
was tried for speed and shelved (Dec 2026): it prefetches links as they scroll into view, and the
extra requests made the small dev database time out (`dashboard_snapshot`, 8 s); tests that count
requests already ignore `next-router-prefetch` ones.

`scripts/*.ts` are standalone Node scripts (not Next.js runtime), so they must polyfill
`globalThis.WebSocket` with `ws` before constructing a Supabase client — supabase-js builds a
RealtimeClient eagerly and Node < 22 has no native WebSocket. The app itself doesn't need this.

Dummy logins (after seeding): `owner@farm.local` / `owner1234`, `manager@farm.local` /
`manager1234`, `worker1` / `1111` (and worker2/2222, worker3/3333). The login field takes a bare
username and appends `@farm.local`. Root `/` redirects by role: workers → `/scan` (their
home since `042`: scan → tree → report a problem; "My logs" is linked there), managers/owners
→ `/dashboard`.

**Worker PINs and Supabase's password minimum:** Supabase Auth rejects passwords under 6
characters, so a 4–6 digit PIN is stored as `pin-<PIN>` (`lib/auth/pin.ts` `toAuthPassword`).
Every path that sets or checks a password — account creation, PIN reset, login, `seed-users.ts` —
must go through it. Passwords are only ever stored hashed inside Supabase Auth; a forgotten PIN can
only be reset (manager → worker page → Reset PIN).

**Planned: PINs for everyone.** Today only workers use a PIN; managers and the owner still have
passwords that can contain letters, which is why the login page opens the number pad but has an
"ABC" toggle. The owner plans to move every account to a numeric PIN later; when that happens,
route manager/owner password setting through `toAuthPassword` too and remove the ABC toggle
(`app/login/page.tsx`).

**Accepted risks (owner's decision — internal, non-commercial app):** 4-digit PINs can be
brute-forced against predictable usernames, limited only by Supabase's per-IP rate limit (no
lockout/CAPTCHA). The deterministic photo-audit draw (`lib/photoAudit.ts`) can be probed via
`start-log` to learn which trees need a photo today — the price of it not being re-rollable.
The QR payload is guessable (`QR_<treeId>_v1`, `qrCodeForTreeId`) and the labels are already
printed and laminated: typing it into the scan page's manual field counts as a real scan, so
presence rests on GPS once trees are located. And since Dec 2026 **any form opened
without a scan** (a to-do tapped on `/today`, the tree page reached directly or by Back) is
logged with `qr_value = ''` and no presence flag (owner's ruling) — it rests on the
at-the-farm GPS check alone. Supervisors see a quiet "not scanned" note on such logs. A worker can also reuse one of their own
uploaded photos for a later audit (`submit-log` only checks the photo is in their folder).
The farm is a closed system, so the owner accepts both.

## Architecture

### Schema

- `supabase/migrations/*.sql` + `types/database.ts` (hand-written) are the **actual, live schema**.
  Tables: `users`, `workers`, `trees`, `task_definitions`, `assignments`, `task_logs`, `sets`,
  `alerts`, `products`, `problem_types`, `problem_steps`, `problem_cases`, `problem_case_actions`,
  `zone_routine_logs`, `todo_assignments`, `problem_case_assignments`, `care_plan_types`, `care_plan_steps`, `care_plans`,
  `care_plan_actions`, `problem_report_reviews`, `problem_case_reports` (`042`), plus the rollups `daily_log_counts` / `daily_fruit` (`016`). Views:
  `effective_task_logs`, `set_state` (`013`), `worker_stats`, `tree_summary` (`016`). Functions
  (`014`): `submit_task_log`, `correct_task_log`, `void_task_log`, `manager_set_failed`,
  `sync_set`, `set_available_at`, `dashboard_snapshot`; (`016`) `rollup_apply`, `rollup_rebuild`,
  `fruit_by_grade`; (`024`, `025`) problems — see "Problems" below. Migrations from `015` on are additive and re-runnable (`IF NOT EXISTS`, self
  backfilling) — prefer that over editing old table migrations, so deployed DBs never need a wipe.
  `018_security_hardening.sql` re-runs on every `db:migrate`: it pins `search_path` on every
  function in `public`, restricts all RLS policies to `TO authenticated`, and revokes
  anon/`worker_zones` access to the RLS helper functions. But migrations run in file order, so
  018 runs *before* 024 onwards, and a later `CREATE OR REPLACE` resets a pin 018 set — **every
  new function must declare `SET search_path = public, pg_temp` itself** (every one from 024 on
  does); `tests/sql/05_*` is the backstop and fails if one doesn't. Write new RLS policies
  `TO authenticated` (and only `FOR SELECT` — see 043) and new RPCs with `REVOKE EXECUTE … FROM
  PUBLIC, anon, authenticated` (see the end of 014).
- `docs/PLAN.md` describes an **earlier iteration** of the data model (and `prisma/schema.prisma`,
  now deleted, described the same dead design). Don't use it as a reference for the current schema.
- `docs/durian_build_spec.md`, `docs/durian_schema.md`, and `docs/durian_system_docs.md` document the
  current (post-pivot) design in depth — fraud detection layers, alert tiers, trust tiers, photo
  audit policy. Read these for *why* a table/column exists, not just what it contains. Note these
  predate the JSONB→columns pass below, so their example rows show some fields as JSON blobs that
  are now real columns.
- Other docs: `docs/durian_mvp.md` (what's in and out of the current MVP cut), `docs/design-system.md`
  (separate rules for the worker and manager UIs; colour tokens live in `app/globals.css` `@theme`,
  so use token classes like `bg-surface` / `text-primary-ink` and never hardcode a hex value in a
  component), `docs/durian_todos.md` (the original pre-build plan, superseded — history only).
- **`docs/TODO.md` is the work queue.** Before starting a task from it, read its "How to use this
  file" section: tasks are claimed by pushing a `task/T-NNN-…` branch, one task per branch/PR,
  and the PR ticks its own box. Stay inside the task's `Files`; add newly found work as a new task.
  Feature designs live in `docs/features/`.

### JSONB policy — fixed shape means columns

Only two JSONB columns remain, and both are genuinely polymorphic:
`task_definitions.fields` (a form *schema*; every task type has structurally different inputs) and
`task_logs.form_data` (the matching submitted values). Everything with a fixed shape is a real
column — `display_name_th/_my/_en` + `icon` on `task_definitions`, `resolution_*` on `alerts` — which
buys `NOT NULL` enforcement, real FKs (`alerts.resolution_resolved_by` → `users.id`), and no
key-typo class of bug. A set's history is the logs that reference it (`task_logs.set_id`), not an
array or a separate events table.
**When adding a column, default to a real column; reach for JSONB only if the shape genuinely
varies per row.**

Note `I18nString` (`{th, my, en}`) still exists for translated text *inside* `fields` — task field
labels and option labels — resolved by `t()`. Table columns use `taskDisplayName()` instead.
Adding a 4th language is a code change either way (`Lang` in `lib/i18n/t.ts` is a closed union),
so JSONB bought no real flexibility there.

### Auth & role routing

Four roles: `worker`, `manager`, `admin`, `owner` (stored in `users.role`; `admin` is `038`).
**Hierarchy (owner, Dec 2026):** owners edit everyone (nobody edits an owner in the app); admins
see the whole farm and manage supervisors and workers; a supervisor sees only their zones and
team; rules in `lib/auth/hierarchy.ts` (`canEditAccount`, `canAssignTo`, `creatableRoles`).
- **Zones:** `users.zone_sides` (`039`, zoneKey list like `{AL,AR}` / `{D,EL,ER}`). `getSession()` /
  every `require*` gate returns `scope` — null (owner/admin = whole farm) or the supervisor's
  list (`[]` = sees nothing). Every manager list API filters with `withScope()` /
  `scopeOrFilter()` (`lib/auth/scope.ts`); routes taking an id check `itemInScope()` /
  `treeInScope()` and answer **404** out of scope. `dashboard_snapshot`, `fruit_by_grade`,
  `log_total` take `p_sides` (NULL = all). A new manager API must apply the scope
  (`tests/unit/api-gates.test.ts` fails a `app/api/manager/` route that doesn't). Field-work
  undo routes (zone sprays, watering) give a supervisor staff rights only in their zones.
- **Teams:** `workers.supervisor_id`. A supervisor's Workers list is their team (+ themselves;
  `not_your_team` 403); workers still scan and report anywhere. The "Who did it" picker lists
  the recorder's team first.
- **Staff page** (`/managers`, owners + admins): create/edit admins and supervisors, roles
  (owner only), zones; each supervisor's (and the whole farm's) problem progress — live + new
  reports, overdue visits, on-time rate and closed in 30 days — from `zone_problem_progress`
  (`042`) summed over their `zone_sides`, each number linking to `/problems?zones=…`. `workers` has TWO FKs to `users` now, so embeds must name the column:
  `users!worker_id(...)`, `workers!worker_id(...)`.
- SQL role checks use `role <> 'worker'` for "staff" (migrations before `038` can't name 'admin').

**The UI calls `manager`
"supervisor"** (Thai: หัวหน้าคนงาน, the farm's own word; Burmese: ကြီးကြပ်သူ) — only on-screen
words were renamed; the role value, `/api/manager/*`, `(manager)` and `requireStaff` keep
their names. A supervisor is a worker who also gets the supervisor screens: every staff
account has a `workers` row (`027`; created with the account), so they can scan, log tasks,
use `/today` and "my logs" — those routes use `requireFieldWork()` (worker + manager + owner).
**What a worker (role `worker`) can do** (farm, Dec 2026 — workers don't plan their own day,
the supervisor tells them in person): report a problem, and record a live problem's
treatment/check on that tree when told to. `start-log` refuses every other form
(`staff_only_task`); `/today` and `/zone-spray` redirect workers to `/scan` (their server
layouts); the worker tree page hides the growth guide, care plans and the task list.
Staff land on `/dashboard`; "My work" in their header and "Go to the supervisor dashboard" on
`/today` link the two. The Workers page lists only role `worker`. Auth is Supabase Auth
(email/password, email confirmation off since workers have no email access).

- `middleware.ts` only enforces "is there a logged-in user" and redirects anonymous requests to
  `/login` (except `/login`, `/auth`, and any `/api` path).
- **All authorization lives in `lib/auth/gate.ts`.** `getSession()` (React `cache()`d, so a layout
  and its page share one lookup per request) returns `{ userId, role, displayName, active }`.
  Layouts and `app/page.tsx` call it and redirect role mismatches (`/dashboard` ↔ `/scan`); the
  worker layout also sends deactivated workers to `/login?reason=inactive`. If you add a new
  top-level page route, give it a role check too — there's no shared guard for pages.
- **API routes** call `requireStaff()` (supervisor/admin/owner), `requireAccountAdmin()` (the
  Staff page) or `requireFieldWork()` (every role) — each refuses deactivated accounts. Each
  returns `{ ok: true, userId, role, admin, scope }` or `{ ok: false, response }` to return
  directly. Since the admin client bypasses RLS, this check is the *only* authorization — every
  new API route must call one (a missing check once let workers read and dismiss their own fraud
  alerts; `tests/unit/api-gates.test.ts` now fails a handler without one). Only an owner can
  resolve, dismiss or reopen a fraud alert about their own work (`own_alert`).
- Two Supabase server clients exist in `lib/supabase/`: `server.ts` (`createClient`, cookie-bound,
  respects RLS, used to read `auth.getUser()`) and `admin.ts` (`createAdminClient`, service-role,
  bypasses RLS). The established pattern in every API route and server layout is: use the cookie
  client only to get `user`, then use the admin client for all actual data access plus a manual role
  check in TypeScript. RLS policies (`supabase/migrations/011_rls_policies.sql`) exist as
  defense-in-depth, not as the primary authorization mechanism, and **only ever allow reading**:
  `043` dropped 011's write policies, which let a supervisor skip the routes' checks through the
  database API (the anon key is public), and `tests/sql/05` fails if one comes back.
- Never import `lib/supabase/admin.ts` into a client component — it holds the service-role key.

### Worker submission flow — `start-log` / `submit-log`

This is the core domain flow and spans several files:

1. Worker scans a QR (`components/worker/QrScanner.tsx` / `html5-qrcode`) or types a tree ID, landing on
   `/tree/[treeId]`, then opens a task at `/tree/[treeId]/task/[taskDefId]`.
2. Opening the form calls `POST /api/start-log` (`app/api/start-log/route.ts`). The server decides
   `photoRequired` right then (based on `task_definitions.photo_policy_mode`: `always`, `never`, or
   `audit_only`, where the random-sample rate comes from the worker's `trust_tier` and the
   `PHOTO_AUDIT_RATE_TRUSTED` / `_STANDARD` / `_AUDIT` env vars — deployment config, not DB data)
   and returns a signed token (`lib/logToken.ts`, HMAC-SHA256 keyed by the `LOG_TOKEN_SECRET` env
   var, constant-time verified). The token binds the photo decision, the form-open time and the
   QR-scan time, so a worker can't skip the photo or backdate timings by tampering with the
   client. (It used to be keyed off the first 32 chars of the service-role key — a public JWT
   header shared by every Supabase project, so tokens were forgeable.) The form
   always shows the photo picker; `photoRequired` only decides whether submit is blocked without
   one. (Most seeded task definitions currently use `never`.)
3. The form itself is schema-driven: `task_definitions.fields` is a JSON array of `TaskField`
   (`types/database.ts`), rendered generically by `components/worker/TaskFormRenderer.tsx` which
   dispatches per `field.type` (`numeric_counter`/`slider`, `dropdown`, `color_picker`,
   `severity_picker`, `grade_counter`, `set_picker`, `toggle`) to the matching
   `components/worker/*` widget. Adding a new field type means adding a case here *and* a widget
   *and* a case in `lib/validation/fields.ts` (and `bounds.ts` if it's numeric).
4. Submitting calls `POST /api/submit-log` (`app/api/submit-log/route.ts`), which verifies the
   token, enforces the server's earlier photo decision, runs `lib/validation/index.ts` (see
   Validation engine below), then calls the **`submit_task_log` RPC**. That Postgres function
   inserts the log *and every consequence in one transaction*: ribbons → one set per colour
   (refusing a colour already open on the tree; 041); fruit count / harvest → check the set is open on this
   tree, refuse a recount above what remains, flag an over-harvest; pest moderate/severe, fraud
   flags and over-harvests → `alerts` rows; then `sync_set()`. There are no fire-and-forget side
   effects (they used to be, and could be lost when Vercel froze the function after responding).
   RPCs never raise for domain errors — they return `{ error: "<code>", ...details }`.
   - **Idempotent:** the token carries a random `submissionId`, stored in
     `task_logs.submission_id` (unique). A retry after a lost response returns the original log
     (`duplicate: true`) instead of inserting a second one.
   - **Token renewal:** `start-log` accepts `previousToken` (an expired or draft-restored token for
     the same worker/tree/task, ≤ 12 h old) and keeps its form-open/QR-scan times, photo decision
     and submission id — so a timed-out or restored form isn't flagged "too fast" and can't be
     duplicated. The task-page draft (`lib/client/drafts.ts`: localStorage, per person, ≤ 12 h) stores the token for this.
   - **Lock order:** every set-touching RPC (`submit`, `correct`, `void`, `manager_set_failed`)
     locks the **tree row first**, so writes to one tree serialize and `sync_set` sees them all.
5. `SKIP_VALIDATION=true` (env var, also toggled by `npm run dev:test`) skips the photo-audit roll
   and the **presence and timing** checks — the ones a laptop can't satisfy. Field and bounds
   checks, and the RPC's domain rules, always run. Never set in production — and it is ignored
   there anyway (`VERCEL_ENV=production`, `lib/validation/skip.ts`).

### Validation engine (`lib/validation/`)

`validate()` in `index.ts` composes independent checks and returns `{ status, flags,
gpsDistanceMeters, rejection? }`. A `rejection` is structured — `{ code, field, option?, limit? }`
(`rejection.ts`) — never prose, so the form can name the field in the worker's language and
highlight it.
- `presence.ts` — QR value must match `tree.qr_code`; a typed tree ID gets `manual_entry`
  (reviewable, not fraud) and another tree's QR `qr_mismatch` (tier-1 fraud alert). GPS is an
  **"at the farm" check only**: a fix whose distance from the farm centre minus its accuracy
  (`task_logs.gps_accuracy_m`, `022`) exceeds the fence radius → `gps_off_farm` (tier-2 alert);
  no fix → `gps_missing` (flag, no alert). The fence is `FARM_LAT` / `FARM_LONG` /
  `FARM_RADIUS_M` (defaults: middle of zone A, 1000 m; `farmFence()`). **Per-tree GPS is not
  judged** — trees are ~9 m apart, phones under canopy are off by 10–30 m and cheap ones repeat
  stale fixes (Dec 2026: 293 farm-captured locations collapsed onto 70 spots). The distance to
  a located tree (`location_set_at` set) is still stored in `gps_delta_meters` as a quiet trail.
  Exact tree locations are on hold; the capture UI (`readPreciseGps`, `location_imprecise`)
  stays but nothing depends on it. `gps_off_tree` is the retired per-tree flag (old rows only).
  The task form watches GPS and sends its sharpest fix.
- `timing.ts` — completion time and QR-to-submit time below `task_definitions.min_*_seconds` →
  `completion_too_fast` / `qr_to_submit_too_fast` flags.
- `fields.ts` — every `required` field is present and option-backed fields (`dropdown`,
  `color_picker`, `severity_picker`) hold one of their declared `options[].value`s → **hard
  reject**. Exists because the API is callable directly, bypassing the form's client-side checks.
- `bounds.ts` — non-numbers, non-integers (when `step` is whole) and values outside
  `field.min`/`field.max` are a **hard reject** (422); outside `warn_below`/`warn_above` is a
  **soft flag** only (`value_out_of_warn_range:<field>`).
- Flags accumulate into `validation_status`: `rejected` (fields/bounds violation, not saved) vs.
  `flagged` (any other flag present, saved) vs. `passed` (no flags). This is one layer of the
  multi-layer fraud detection system described in `docs/durian_system_docs.md` §8 — behavioral
  pattern checks (Layer 5) are not implemented yet.

### Corrections & voids — `task_logs` stays append-only

Workers can fix or retract their own submissions **on the Bangkok day they logged them**
(`/my-logs`, `app/api/my-logs/[logId]/correct` and `.../void`); after that only a manager can
(`app/api/manager/logs/[logId]/correct` and `.../void`, from the log detail page). Both share
`lib/server/amendLog.ts`; the RPCs enforce ownership and the day window (`lock_log_root`,
`correction_window_closed`). Amendments never UPDATE or DELETE a `task_logs` row. They insert a new row with
`correction_type` = `correction` | `void`, `correction_of_log_id` = the **root** log's id (never
another correction), and a required `correction_reason` (migration `012_task_log_corrections.sql`).
A record's full history is therefore `log_id = :root OR correction_of_log_id = :root`; the latest
correction holds the current values, and any `void` row retracts the whole chain (further
corrections/voids return 409; a unique index makes a concurrent double void fail too).

Both go through RPCs (`correct_task_log`, `void_task_log`) that lock the root row and re-sync the
record's set. Corrections re-run field and bounds checks (presence/timing flags from the original
visit carry over). Fields that identify a set — a bloom's ribbon colour, a harvest's set — are
locked (`locked_field`): moving fruit between sets is void-and-relog. A bloom can't be voided once
its set has fruit counts or harvests. Voiding dismisses tier-2/3 farm-health/compliance alerts
the record raised; fraud alerts and every tier-1 alert are kept deliberately, and a record voided
while flagged still counts in `worker_stats` — voiding must not erase evidence. The amendment row
keeps the record's `worker_id`; `amended_by` (`021`) names who made it.

**To read logs for anything that counts or displays them, use the `effective_task_logs` view**:
one row per live record, latest correction applied, voided records removed. Reading `task_logs`
directly double-counts corrections and counts voided records.

### Derived state — computed in SQL, never stored

Nothing derived is cached in a column (see CONTEXT.md "Derived state"). Computed on read:
- `worker_stats` — logs, flagged ("needs review"), average completion time; all-time + last 90
  days — summed from the daily rollups.
- `tree_summary` — last log (top-1 index lookup per tree), open alerts (open + reviewed), tier-1
  present, open sets.
- `set_state` — a set plus bloom flowers, latest fruit count, harvested, remaining, lost, stage.

**Daily rollups (the scaling layer, `016_rollups.sql`).** `daily_log_counts` (day × zone × side ×
task × worker × status → count, completion-time sums) and `daily_fruit` (… × grade → fruit). The
write RPCs maintain them in the same transaction via `rollup_apply(root, ±1)` (−1 before an
amendment, +1 after), so they're exact and have one writer. Dashboard counts/fruit,
`worker_stats` and the Logs page's grade totals read these instead of scanning every log —
measured at 300k logs: dashboard ≈ 65 ms vs ≈ 3 s for the old full scans. **Any direct
INSERT/UPDATE/DELETE of `task_logs` outside the RPCs (test cleanup, data fixes) must be followed
by `SELECT rollup_rebuild()`**; `tests/sql/04_*` asserts incremental == rebuild.

Aggregate in SQL, not by fetching rows into JS: PostgREST silently caps every response at 1000
rows (a client `.range(0, 9999)` can't raise it). For a list that can exceed 1000 rows, page with
`lib/supabase/fetchAll.ts`.

### Sets — bloom → fruit count → harvest

A set is one ribbon group on one tree ("group" on screen), identified in the field by its ribbon
colour. `sets` holds only identity and lifecycle dates; every count is derived (`set_state`). At
most one **open** set per ribbon colour per tree (partial unique index), so a harvest always maps
to exactly one set.
- **Ribbons** (`ribbon_tag_v1`, since `041`) create the sets, one per colour; the season's
  **first bloom** (`bloom_log_v1`) creates none. Harvest window = the season's first-bloom date
  + variety ripening days (`maturation_days()`) … +15 days. Sets from before 041 were created
  by a bloom log (window ± 7 days) and keep their dates. See "Bloom → harvest guide" below.
- **Fruit count** (`fruit_count_v1`, repeatable) records fruit still on the tree; it can only go
  down. `remaining` = latest count (or the ribbon count, `set_start_count()`) − harvested since
  that count.
  `set_available_at(set, at, exclude)` is the ONE definition of "available", used by submit
  (fruit-count ceiling, over-harvest flag) and by corrections, which re-apply the same rules as
  they were at the record's time (and re-sync the over-harvest and pest alerts both ways).
- **Harvest** (`harvest_log_v1`) picks an open set (`set_picker`). More than `remaining` is saved
  but flagged `harvest_exceeds_set` with a tier-2 alert. The set closes when `remaining` ≤ 0 or
  the worker ticks "last pick" (`final_pick`); leftovers count as `lost`.
- `sync_set()` is the only writer of `closed_at`/`close_reason` (except a manager's manual
  `failed` via `manager_set_failed`, from the set card on the tree page), and it reopens a set if
  a correction/void brings `remaining` back above 0. A last pick may have no fruit
  (`grade_counts.required_unless = "final_pick"`; see `isRequired` in `lib/validation/fields.ts`).

### Problems — report → treat → check → close (`024_problems.sql`)

A **problem case** is one problem (root rot, thrips…) on one tree. Like sets: identity and
lifecycle in `problem_cases`, everything else derived. At most one live case per problem per tree.
- **Report → sort** (`042_report_sorting.sql`, farm feedback Dec 2026: workers can't
  diagnose). A worker's report (`problem_report_v1`) is photos (1–10, `max_photos`; such a field
  stores a `string[]`, read through `photoUrls()` in `lib/photoValue.ts`), how bad (1–4) and an
  optional note — **no problem type, no case**; `submit_task_log` strips any `problem_type`.
  The supervisor is alerted (`problem_reported`: severity 3–4 tier 1, 1–2 tier 2) and the tree
  page says it's waiting. The report sits in `problem_report_inbox` (no case, no
  `problem_report_reviews` row) — "New reports" on `/problems`, a dashboard tile, the alert —
  until a supervisor **sorts** it at `/problems/reports/[logId]` (`sort_problem_report`, staff
  only, all or nothing): each row (problem + how bad) opens a case and starts its plan now
  (`manager_open_case`), or, for a problem already live on the tree, links the report to it
  (raising severity if higher); or "no problem found". `problem_case_reports` links reports to
  cases (many to many); sorting resolves the alert. Each picked problem previews its plan —
  treatments by day with their products, or "no medicine this step" — and so does each sorted
  one (`PlanPreview`; farm, Dec 2026: "where's the medicine for it?"). `case_todos` has no
  `no_product`, so the APIs that send to-dos add it (`withNoProduct`, `lib/server/stepProducts.ts`)
  and every to-do list shows `StepProducts` under a treatment (the supervisor tree page shows
  each live case's next one). A worker can't void/correct a sorted report
  (`report_already_sorted`); staff can, and the cases stand. Pre-042 reports (with `case_id`,
  `submit_problem_report` `029` / merges `035`) keep their rules; `029` is a pass-through now.
  `problem_case_reporters` counts both kinds. The crew lead (หัวหน้าคนงาน) is a **supervisor**
  (the `manager` role); there is no lead role.
- **"Who did it"** (`042`): treat/check forms start with a required `worker_multi_picker`
  field `doers` (worker ids; options = every workers row, hydrated by `lib/server/taskDefs.ts`;
  `components/worker/WorkerMultiPicker.tsx` ticks the recorder and lists their team first).
  Stored in `form_data.doers` — no table; `check_doers()` refuses unknown ids (`invalid_doer`),
  `log_doers()` falls back to the recorder for old logs and zone-spray treatments. Each person
  named gets one job (`worker_jobs` view; Workers list and worker page). The rollups and
  `worker_stats` still credit the recorder, so record counts aren't inflated.
- **One form for a whole tree** (`045`, farm usage Dec 2026: 53 untreated problems on 19 trees):
  with two or more treatments due, the tree page's big button opens `/tree/[treeId]/treat` — tick
  what was done, pick each one's product, and give the people, photo and note once. `start-log`
  with `wholeTree` → `POST /api/submit-treatments` → `submit_tree_treatments`, which writes one
  ordinary `problem_treat` log per problem through `submit_task_log`, all or nothing; a step
  someone else has treated meanwhile is refused (`step_already_done`). What both submit routes
  share (token and photo checks, the log row, error statuses) is `lib/server/logSubmission.ts`.
- **Burmese** for problem names/symptoms/steps lives in `supabase/seed/04_problems_my.sql`
  (runs after `03`, which fills `_my` with Thai); machine-translated, a fix is a seed edit.
- **Products** are the farm's register (58, `product_id` `R27` = register #27; seed `03`).
  Some workers can't read the names, so a product carries what helps match the shelf (`033`):
  `package_*` (the bottle/bag: "ขวดฉลากฟ้า"), a photo (static `public/products/<id>.jpg`
  listed in `lib/productPhotos.ts` — a deploy, no migrate) and `product_group`. `spray_kinds`
  (draft, farm to confirm) puts a zone-spray kind's products first on `/zone-spray`; plan
  steps' `suggested_products` show as photo chips under the treat to-do on the tree page
  (`components/worker/ProductChips.tsx`). All reach the browser as product-picker options
  via `lib/server/taskDefs.ts`.
- **Plan** = the problem type's `problem_steps` (treat / check, `day_offset` from
  `plan_started_at`). Steps, problem types and products are **seed data**
  (`supabase/seed/03_problems.sql`, upserted on every `db:migrate`; unlisted rows deactivate) —
  fixing a step is a seed edit. Only root rot weeks 1–5 are farm-confirmed (`confirmed`); the
  rest show a "draft" badge. **No prescribed doses**: steps suggest products, the worker records
  the product and a photo of the product/mix — **no amount or unit** (farm, Dec 2026: only the
  product matters; also dropped from the care-plan forms and zone sprays. Old logs keep theirs
  in `form_data`, no longer displayed).
- **To-dos are derived** (`case_todos`): a treat step is done by a log for that step; a check
  step by ANY check on/after its due date (one late visit covers earlier checks). Plus a rolling
  **severity follow-up** (farm-confirmed): level 2 every 3 days, 3–4 daily (`step_id` NULL).
  `lib/derived/todos.ts` `actionableTodos` collapses them to what needs a visit. A step has
  **days allowed** (`problem_steps.grace_days`, T-107): `due_date` is its last allowed day and
  `due_today` means "to do now". Only first treatments have any (3, set at the end of seed `03`):
  a plan starts the moment its report is sorted, so without them every first treatment was
  overdue the next morning. Treat/check
  logs carry `task_logs.case_id` / `step_id` (root rows only; signed into the log token by
  start-log, so they can't be swapped). `problem_case_logs` = a case's effective logs.
- **Closing**: a worker's check can propose it (`ready_to_close` + photo → status
  `ready_to_close`, tier-2 alert, to-dos pause); only a manager closes (`manager_case_action`
  `close`, photo required) — also `set_severity`, `set_problem_type` (diagnosis; restarts the
  plan), `extend`, `reopen`, audited in `problem_case_actions`. `sync_case()` is the only other
  writer of `status`; voiding a report with no other logs voids the case (`case_has_activity`
  otherwise). Severity = latest of report, checks, manager override (`problem_case_state`).
- **Field types** for these forms: `problem_picker` / `product_picker` (options filled in from
  the DB by `lib/server/taskDefs.ts` — every server path that serves or validates a definition
  goes through it), `multi_choice`, `photo` (own-folder URLs only, `lib/server/photos.ts`; locked
  in corrections), `text`. `/api/task-definitions` returns inactive definitions too (old
  `pest_inspection_v1` logs still render); screens offering tasks filter on `active`.
- **Zone watering** (`zone_routine_logs`, `zone_todos`): one row per zone side per Bangkok day,
  logged from `/today`; root/base-rot trees are listed to water less. Not a task_log (no tree/QR).
  It replaced the per-tree `watering_v1` task (retired like `pest_inspection_v1`: inactive, old
  logs still render). e2e specs use the soil check as their quick task (`helpers.QUICK_TASK`).
- A manager can open a case without a report (`manager_open_case`, `026`; action `open`
  carries the severity) — `scripts/open-survey-cases.ts` (dry run; `--apply --actor <email>`)
  does this for the survey's recorded problems.
- **Nobody is assigned a problem** (farm, Dec 2026: the supervisor directs the work in
  person; "take this problem" and the case assignee were removed in `042`'s PR). The
  `036`/`037` tables and views (`problem_case_assignments`, `worker_problem_load`) stay,
  unused, and so does `todo_assignments` (zone watering to-dos; its route and the "assigned to
  you" marks were removed in the Dec 2026 audit — prod had no rows). The dashboard's
  overdue list is grouped by zone side.
  Alerts have no "Seen" button any more (owner); old `reviewed` alerts stay on the Open tab.
- **The bell** (`/alerts`, Open tab; T-109) answers "what needs doing?": overdue work, then work
  whose last day is today (one row per tree, `bellWork()` in `lib/derived/bellWork.ts`, built
  from the `/work` report), then new reports waiting to be identified, then other alerts. Work with
  days left stays out until its last day; `/work` lists it. An identified report's alert is closed
  and can't be reopened (`report_already_sorted`; `046` closes leftovers on every `db:migrate`).
- **Problem plans show calendar dates**, never day numbers ("วันที่ 42" reads as a date in Thai).
- **Manager screens** (`025_problem_reports.sql`): `/problems` (list from `problem_case_list`:
  case state + overdue count / next due) and `/problems/[caseId]` (timeline with photos,
  before/after photo comparison, plan to-dos, the reports it was sorted from, and the `manager_case_action`
  actions; the closing photo must be the manager's own upload). Reached from the dashboard's
  problem tiles (`dashboard_snapshot` `problems` / `overdueProblems`), the tree page, problem
  alerts (they link to the case, or to the sorting page) and the desktop top nav — the phone
  bottom bar stays at five tabs. `worker_problem_timeliness` (plan steps on time / late over 90
  days) is on the worker page.

### Bloom → harvest guide (`041_growth_stages.sql`)

Observation-driven (owner, 21 Dec 2026): the worker picks the stage they **see** and the app
shows what it looks like, what to do and what to avoid. Day ranges are only hints.
- **Season** = a tree's first-bloom record (`bloom_log_v1`, photo only, once per season;
  `bloom_already_recorded` otherwise), derived in `open_seasons`. A season ends when all its
  groups are closed, or after 200 days.
- **Ribbons** are tied only after the last thinning (`ribbon_tag_v1`, a count per colour).
  `submit_ribbon_tags` splits one form into one log + one set per colour, all or nothing.
  `sets.bloom_log_id` = that ribbon log, `sets.season_log_id` = the bloom, and
  `bloom_date`/window = first bloom +120…+135. The start count comes from `set_start_count()`
  (old sets: `flower_count`). Fixed colour order in `lib/ribbons.ts`: red = most advanced.
- **Stages** (`growth_stages`, seed `06`; tree level before ribbons, group level after) are
  recorded by "I did this" (`stage_check_v1`, `task_logs.stage_id` + `set_id` for a group,
  signed into the log token as `stageId`/`setId`), or by the stage's own form
  (`records_with`: bloom, ribbons, harvest). A supervisor's approve harvest / not yet is
  `manager_set_action` → `set_actions`. That's guidance only; harvest isn't locked.
  `growth_stage_events` is the history.
- **Nudges** (`growth_targets`, `growth_nudges`): effective day = the last recorded stage's
  `day_from` + days since. When the stage expected for that day is later than the last one
  recorded, the tree shows under "🌸 Go and check" on `/today`, plus a dashboard link. It is
  never overdue; each tree/group runs on its own clock.
- Screens: the season/group cards on the tree page (`components/worker/GrowthGuide.tsx`),
  `/tree/[treeId]/stage?set=` (picker + instructions), the supervisor's `GrowthPanel`, and the
  **Bloom page** `/bloom` (`042` `bloom_progress(p_sides)`): per zone side, trees and ribbon
  groups at each stage (their last recorded one), trees with no first bloom, the harvest
  window; tapping a stage lists its trees. The dashboard's "trees to check" link opens it.

### Care plans — a fixed schedule from a Day 0 (`030_care_plans.sql`)

A **care plan** is a schedule of steps for one tree counted from a Day 0 — so far only the
farm's **post-harvest recovery plan** (120 days, PH-01…PH-15, `supabase/seed/05_care_plans.sql`,
from `trees_data/แผนฟื้นฟู…xlsx`). Same shape as problems: identity in `care_plans`, to-dos
derived (`care_todos`, `care_plan_state`), logs carry `task_logs.plan_id` / `plan_step_id`
(root rows; signed into the log token by start-log as `planId` + `stepId`).
- **Start:** automatically when a harvest leaves the tree with **no open set** (its last
  pick; `maybe_start_post_harvest` in `submit_task_log`), Day 0 = that harvest's Bangkok date;
  or a supervisor starts it for a tree / a zone side (`manager_start_care_plan`, from the
  supervisor tree page or `/plans`) for trees picked without a harvest log. One open plan per
  type per tree; a new start supersedes the old one.
- **Steps** have a window `[start_day, end_day]`: shown from the start, overdue after the end,
  done by one log of that step (`step_already_done` otherwise). Each step names its form:
  `care_task_v1` (products if any, photos 1–4), `care_group_v1` (day-1 health group A–D, the
  farm's meanings), `care_pest_check_v1` (PH-08) and `care_approval_v1` (day-120 checklist +
  decision). PH-08 is a **repeating step** (`repeat_days` 7, farm's answer): each log says
  "still found — sprayed" (due again 7 days after that log — the re-spray reminder) or "gone".
  A worker's "gone" waits for a supervisor (`awaiting_confirmation`; owner's ruling, like
  closing a problem): `manager_care_step_action` `confirm_clear` finishes it, `reject_clear`
  makes it due again that day (`care_plan_actions`, from the supervisor tree page). A
  supervisor's own "gone" counts at once. `care_step_state` derives all of it.
  `staff_only` steps (the sheet's crew lead / farm manager = the manager role) refuse a
  worker (`step_staff_only`); workers see them locked.
- **Close:** a day-120 log with decision `approved` closes the plan (`sync_plan`, the only
  writer besides cancel/supersede); "not yet" leaves the step to redo; voiding the approval
  reopens. Workers see plan steps on the tree page and `/today` (one row per tree, built in
  SQL by `today_plan_trees` so it never truncates). A step can't be logged before its window
  (`step_not_started`) or twice. Voiding/correcting a last-pick harvest cancels the plan it
  started if nothing was logged on it (`resync_harvest_plan`); a late last pick never resets a
  plan still inside its length — it raises a tier-2 `care_plan_kept` alert instead. A
  worker's PH-08 "gone" raises `care_step_gone` until a supervisor confirms or rejects it.
  Retired trees drop out of `care_todos` and can't be retired with an open plan.

### Zone sprays (`031_zone_sprays.sql`)

One record for spraying a **zone side** — the whole of it, or a row range (e.g. AL rows
1–15) — without scanning each tree (farm request; seriously ill trees are still logged one by
one). Like watering, `/today` has a row per zone with a "Spray" button that opens `/zone-spray?zone=`:
any number of the farm's 8 **spray kinds** (`lib/zoneSprayKinds.ts`; they're mixed in one tank,
so `zone_sprays.spray_kinds` is a list since `032` — read it through `sprayKindsOf()`; the old
`spray_kind` holds the first), whole zone or some rows (`whole_zone`; no rows sent = the zone side's first..last row),
products (required; "no product" counts — the treatment logs it writes must pass `problem_treat_v1`'s checks, or a later correction is stuck), 1–4 photos of the mix (required). Only the clear-match kinds treat cases
(owner's ruling, `zone_spray_kind_problems`; a mixed spray treats every listed kind's): root rot → root/base rot, leafhopper → leafhopper;
the rest only record the spray (`problem_type_id` is the pre-kinds way, still accepted).
`log_zone_spray` records the **treatment** of every open case of those problems on the covered
trees: each case's earliest due, not-done treat step gets a `problem_treat` log through `submit_task_log`, tagged
`task_logs.zone_spray_id` (passed only by this RPC) with `qr_value = ''`. Follow-up checks
still need a visit. `void_zone_spray` (logger same day, or staff) voids the spray and those
treatments. Supervisor tree pages list the sprays that covered the tree.
The supervisor's **daily work report** (`/work`, `app/api/manager/work`; linked at the top of
the dashboard, desktop nav tab) shows per zone side, for a day or a Monday–Sunday week: watering,
zone sprays (a spray that treats no case writes no `task_log`, so this is the only supervisor
screen that shows it), tree records grouped by task (each opens `/logs/[logId]`), and what is
outstanding *now* (`case_todos` via `actionableTodos`, visible `care_todos`). Read-only.
A summary card on top (`summarizeWork`, `lib/derived/workSummary.ts`) totals it — done in the
period, outstanding now, zones not watered, who did what — and the dashboard's link to `/work`
shows today's totals from the same query.
The **zone A map** (`/map`, linked from `/problems` and the desktop nav) draws every active
zone A tree as a dot, red when it has a live problem case, so the crew lead can walk to it.
It is a schematic from `row_num` / `position` laid out like the farm's drawn map
(`lib/derived/zoneMap.ts`), never from GPS; it reuses the Trees and Problems queries.
After a problem report the tree page offers "send the photos to the LINE group"
(`components/worker/ShareToLine.tsx`, phone share sheet; LINE share link as a fallback).

### Time — always Bangkok

All date formatting and day/week/month bucketing goes through `lib/time.ts` (`formatDateTime`,
`formatDate`, `todayBkk`, `rangeStart`, …), which always uses `Asia/Bangkok`, whatever the device
or server timezone (Vercel is UTC). In SQL, use `AT TIME ZONE 'Asia/Bangkok'`. Never call
`toLocaleString()`, `toISOString().slice(0, 10)` or `setHours(0)` on a date elsewhere. Dashboard
ranges are calendar periods (week starts Monday).

### Client data — TanStack Query

Pages fetch through hooks in `lib/client/queries.ts` (cache keys in `qk`), backed by a
`QueryClient` in `components/QueryProvider.tsx` with `staleTime: Infinity` (the dashboard
snapshot is the exception: 60 s + refetch on focus, so an overnight tab isn't stuck on yesterday). Data loads once and is
reused across pages until the user taps Refresh (`RefreshBar`) or a mutation invalidates it, so
filter/tab switches are instant. The manager overview is a single RPC (`dashboard_snapshot`)
pre-grouped by every zone × range, so switching zone/range on the dashboard makes no request. After
a write, invalidate every query whose numbers it changes (e.g. resolving an alert →
`qk.alerts`, `qk.overview`, `qk.trees`). Fetch with `lib/client/api.ts` `api()`, which throws an
`ApiError` carrying the response's error code. Sign out with `useSignOut()`
(`lib/client/useSignOut.ts`), which also clears the query cache and form drafts — farm phones
are shared.

### Errors — codes, not prose

API routes return `{ error: "<code>", ...details }` and never display text (some used to return
Thai or English strings that were shown verbatim to everyone). The client turns codes into text
with `errorMessage()` in `lib/i18n/labels.ts`, which looks up `err_<code>` in the dictionary.
Rejections become `rej_<code>`, flags `flag_<code>`, alert subtypes `alert_<subtype>`. A new error
code needs a dictionary entry in all three languages.

### i18n

Three languages (`th` default, `my` Burmese, `en`). `lib/i18n/t.ts` resolves an `I18nString`
(`{ th, my, en }`) to one display string.

- **Static UI text** lives in `lib/i18n/dictionary.ts` (`dict`, keyed by `DictKey`). Client
  components use `const { lang, tr } = useT()` and call `tr("key", { var })` (`{var}`
  placeholders are interpolated). Machine codes (task types, flags, alert subtypes, errors) become
  text only through `lib/i18n/labels.ts` — never render a raw code. Server components
  can't read the language, because it's stored in `localStorage` (`LanguageContext.tsx`, switched
  by `components/LanguageToggle.tsx`), so they use `<T k="key" />` (`components/T.tsx`). That makes
  only the text itself a client component. New UI strings belong in `dict` with all three
  languages, not hardcoded Thai. On a worker's first sign-in on a device, the UI switches to
  `workers.language` (set by their manager) unless they already picked one; `<html lang>` follows.
- **Task names and field labels** come from the DB (`I18nString` inside `fields`, or the
  `display_name_*` columns via `taskDisplayName()`).
- **People's names:** `users.display_name` is as typed (often Thai script for Burmese
  workers); `users.display_name_en` (added in `013`) is the English spelling. Show names
  through `personName()` (`lib/personName.ts`) — "name (English)" in every language; the
  views' `worker_name` / `done_by_name` are built the same way in SQL.
- **Durian varieties** (`lib/i18n/varieties.ts`): `trees.variety` stores the romanized name
  (`Monthong`, …) whatever the UI language is. Translations are display-only, through
  `varietyName()`. Never store a translated variety. A tree whose variety nobody has recorded
  stores `UNSPECIFIED_VARIETY` ("Unspecified", shown as ไม่ระบุ) — never a guessed cultivar.
- **The tree list** comes from the field team's surveys: `data/trees_zone_a.csv` (made by
  `scripts/normalize-tree-sheet.ts`), `data/trees_zone_bc.csv` (zones B and C) and
  `data/trees_zone_de.csv` (zones D and E) — B to E from the farm's sheets, Dec 2026, no ages
  or varieties yet; the B/C sheets' GPS is not imported (stale fixes) — are read by the QR labels and
  `trees:sync` (every `data/trees_*.csv`); the dev tree seed reads zone A. Zone A has three
  sections: `AL`, `AR` and the newer `AN` (side `N`, migration `020`); zone E has `EL`/`ER`.
  **Zones B, C and D have no sides**: their trees are coded `D1-1` and stored with side `''` (empty string,
  not NULL, so zone/side joins and keys keep working; `028`). `trees.planted_date` is
  nullable (`028`) — a tree nobody has dated stays blank.
  The sheet records only ages, so `planted_date` is 1 January of the planting year
  (`plantedDateFor` in `scripts/treeCsv.ts`; only the year matters to the farm). A twin tree
  (ต้นคู่ — a second tree planted beside a failing one) shares one QR code and is **one** tree.
  `trees:sync` deletes zone A trees that aren't in the survey, and refuses while anything
  (logs, sets, alerts, assignments) still points to one.

### Route groups

`app/(worker)/` and `app/(manager)/` are Next.js route groups with independent layouts/role guards
(see Auth section). They don't share a navigation shell — worker is a bottom-nav-free mobile flow,
manager has a top nav plus a mobile bottom nav, both rendered from the one tab list in
`components/manager/ManagerBottomNav.tsx` (phone bar: Overview, Alerts, Bloom, Workers, Trees —
Logs is desktop-only since `042`, reached on phones from "All records" on `/work`). Manager pages are client components on the query
hooks; filters live in the URL (`?zone=AL&range=week`), so Back and shared links keep the view.
Change them with `replaceQuery()` (`lib/client/replaceQuery.ts`, native `history.replaceState`),
never `router.replace`: that is a navigation, and refetched the page from the server on every tap.
Shared form pieces: `components/FormField.tsx` (label + red `*` + hint/error),
`components/InfoTip.tsx` (ⓘ tap-to-explain — phones have no hover), `components/QueryState.tsx`.
Period and zone filters use `PeriodBar` / `ZonePills` (`components/manager/FilterGroups.tsx`) —
deliberately different shapes with 📅 / 📍 labels, because identical chip rows read as one choice.

### Deployment (Vercel)

Pushing to `main` deploys production; any other branch deploys a preview (Vercel Authentication
required to view). **CI** (`.github/workflows/ci.yml`) runs lint, `tsc`, unit tests and a build on
every PR, and `main` requires it to pass before merging. The SQL and e2e suites need the dev
Supabase project, so they are NOT in CI — run `npm run test:sql` and `npm run test:e2e` locally
before merging anything that touches SQL, API routes or flows. A PR that changes an RPC's
signature must run `ENV_FILE=.env.prod npm run db:migrate` right after its deploy (or before
merging, when the new SQL is backward compatible). Production uses the prod Supabase project (Singapore), previews the dev one
(Ohio). `vercel.ts` runs all functions in `sin1`, next to the prod DB — every request makes
several Supabase round trips, so the region must match production's. Vercel reads `vercel.ts`
statically on git deploys, so values must be literals (a `VERCEL_ENV` check is dropped and the
deploy fails); previews are therefore slower (Singapore ↔ Ohio), by choice.
Analytics and Speed Insights are mounted in `app/layout.tsx`.
