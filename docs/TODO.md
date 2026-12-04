# TODO — the work queue

The one list of open work for this repo, written so a person **or** a Claude session can pick a
task, do it in its own branch, and tick it off without stepping on anyone else.
Replaces `docs/durian_todos.md` (the original pre-build plan, kept for history only).

---

## How to use this file (read before taking a task)

### Task format

```markdown
- [ ] **T-021** Short imperative title `area:sql` `size:M`
  - Why: one line — the outcome, not the steps.
  - Files: the files/dirs this task owns (create or edit). Two tasks that own the same file
    are never run at the same time — one is `Blocked by` the other.
  - Blocked by: T-020   (or —)
  - Done when: checks a reviewer can verify (tests that pass, behaviour you can see).
  - Notes: anything the next person needs (decisions, links). Optional.
```

| Field | Rule |
|---|---|
| Checkbox | `[ ]` open · `[x]` done (merged to `dev`) · `[-]` dropped (say why in Notes) |
| ID | `T-NNN`, never reused or renumbered. New tasks take the next free number. |
| Tags | `area:` sql · api · worker-ui · manager-ui · i18n · tests · docs · ops · farm · `size:` S (< 2 h) · M (half day) · L (> 1 day — split it if you can) |
| Files | The parallel-safety contract. Name every file you expect to touch. Migrations name their number up front (e.g. `024_…`) so two branches never pick the same one. |
| Shared files | Exception to the rule above: `lib/client/queries.ts`, `lib/i18n/dictionary.ts`, `types/database.ts` and `ManagerBottomNav.tsx` collect small additions from many tasks. Parallel tasks may each *append* to them; rebase on `dev` before the PR and resolve the conflict by keeping both sides. Never reorder or reformat them in a feature task. |
| Blocked by | **Required on every task** — IDs that must be **merged into `dev`** (`[x]`) first, or `—`. Together these make the list a DAG: a task can't start until everything above it in the graph is done. A task is *ready* when it's open, unclaimed and all its blockers are `[x]`. `npm run todo` checks this for you. |
| Done when | Verifiable. "Works" is not a check; "`npm run test:sql` passes incl. new `tests/sql/10_care_todos.sql`" is. |

### Claiming — by branch, not by editing this file

Parallel sessions each work in their own worktree, so an edit to this file in one branch is
invisible to the others until it merges. The claim is therefore the **branch name**, which
everyone sees as soon as it is pushed:

1. `git fetch --prune && npm run todo` — it lists the **ready** tasks (open, every blocker
   merged, no `task/T-NNN-*` branch pushed yet), the blocked ones with what they wait on, and
   the claimed ones. Pick a ready task, top section first. **Never start a blocked task**, even
   if it looks easy; if a blocker seems wrong, fix the `Blocked by` line in a PR instead.
2. `npm run todo -- T-021` explains one task (blockers and their state, who claimed it).
3. Create and **push immediately**: `git switch -c task/T-021-care-todos-view origin/dev && git push -u origin HEAD`.
   (If the push is rejected because the branch exists, someone beat you to it — pick another.)
4. One task → one branch → one PR **into `dev`** (not `main`). PR title starts with the ID:
   `T-021: care_todos view`. `dev` is promoted to `main` (production) by a separate PR once a
   set of tasks has been checked on a preview; run `ENV_FILE=.env.prod npm run db:migrate` then.
5. In the **same PR**, tick the box (`[x]`) and add a one-line result under it if useful
   (`  - Result: PR #23`). Ticking the box is part of the work, so it merges atomically with it.
6. New work found along the way: add a new `[ ]` task at the bottom of the right section in
   your PR rather than widening yours.

With Claude Code: `claude --worktree task-T-021` gives each session its own checkout under
`.claude/worktrees/` (gitignored). Run `npm install` in a new worktree.

### Session routine for an agent

1. Read `CLAUDE.md`, this file, and any design doc the task links.
2. Claim (above). Work only inside the task's `Files`; if you must touch something else,
   say so in the PR description.
3. Before opening the PR: `npm run lint`, `npx tsc --noEmit`, `npm run test:unit`, and — if the
   task touches SQL, API routes or flows — `npm run test:sql` / `npm run test:e2e`.
4. Do not mark a task done that isn't. If you stop partway, leave the box open and add
   `  - Progress: …` with what's left, in the PR.

---

## Now — pilot blockers & housekeeping

- [ ] **T-001** Check prod has migrations 021–023 applied `area:ops` `size:S`
  - Why: #17 added `022_gps_accuracy.sql`; if prod wasn't migrated after deploy, submits fail.
  - Files: — (no code)
  - Blocked by: —
  - Done when: `ENV_FILE=.env.prod npm run db:migrate` has run since #17 deployed and a
    test submission on prod succeeds.

- [x] **T-002** Bring `dev` up to `main` (or delete it) `area:ops` `size:S`
  - Result: fast-forwarded to `main` (243ae45) on 2026-12-04; `dev` is now the integration branch for task PRs.
  - Why: `dev` is 12 commits behind and has nothing of its own; people keep checking it out.
  - Files: — (branch only)
  - Blocked by: —
  - Done when: `git rev-list --count origin/dev..origin/main` is 0, or `dev` is deleted.

- [ ] **T-003** Decide on the `manual` branch (user manual + screenshots) `area:docs` `size:S`
  - Why: 2 unmerged commits from 24 Nov; screenshots predate the review fixes.
  - Files: the manual's files on that branch
  - Blocked by: —
  - Done when: merged with refreshed screenshots, or closed with a note why.

## Feature: products, problem cases & care plans

Design: [`docs/features/tree-cases-and-care-plans.md`](features/tree-cases-and-care-plans.md).
Source data: the three workbooks in `trees_data/` (gitignored) — see the design's "Sources".

```
T-020 products schema ─┬─ T-027 products import ──────────────┐
                       ├─ T-029 products API ── T-030 products page
                       └─ T-021 problems & plans schema ─┬─ T-028 plans import (+T-027)
                                                         ├─ T-026 task defs & field types
                                                         └─ T-022 cases + log links ─┬─ T-023 submit_task_log: cases
                                                                                     ├─ T-024 manager case RPCs
                                                                                     ├─ T-025 care_todos view
                                                                                     └─ T-037 seed cases from survey (+T-028)
T-023 + T-026 ── T-032 worker: report a problem
T-032 + T-025 ── T-033 worker: to-dos on tree page
T-025 ── T-034 worker today list · T-035 manager to-do list · T-039 assignments decision
T-024 + T-025 ── T-031 manager: cases on tree page & case list
T-036 i18n keys (after T-020, any time)
T-027 + T-028 + T-040 + T-041 ── T-038 load confirmed products & plans into prod
```

- [x] **T-020** Schema: products and per-size doses `area:sql` `size:M`
  - Result: `024_products.sql` applied to dev; `test:sql` 11/11 (incl. new `10_products.sql`); size thresholds live in `tree_size_class_for()`.
  - Why: treatment steps point at products; nothing can be prescribed without them.
  - Files: `supabase/migrations/024_products.sql`, `types/database.ts`, `tests/sql/10_products.sql`
  - Blocked by: —
  - Done when: `products`, `product_doses` and enums `product_category`, `product_form`,
    `product_status`, `tree_size_class` exist as in the design; `tree_size_class_for(planted_date,
    at)` SQL function with the default thresholds (decide config vs settings row, note it in the
    design); `verify_product` RPC refuses without `farm_rate` + all three doses
    (`{error: "product_incomplete"}`); RLS `TO authenticated` (staff write, all read); re-runnable;
    SQL test covers verify rules; `tests/sql/05_*` passes.

- [x] **T-021** Schema: problem types, versioned plans, plan steps, step products `area:sql` `size:M`
  - Result: `025_plans.sql` on dev; `test:sql` 12/12 (new `11_plans.sql`). Steps have a `kind` (inspect/apply/other) instead of a `task_def_id`, so plans don't depend on T-026's forms; `activate_plan` / `retire_plan` RPCs; active/retired versions frozen by triggers.
  - Files: `supabase/migrations/025_plans.sql`, `types/database.ts`, `tests/sql/11_plans.sql`
  - Blocked by: T-020
  - Done when: tables and enums `plan_anchor`, `plan_status` as in the design; one `active`
    version per plan (partial unique index); `step_code` unique per version; step product FK to
    `products`; SQL test covers the one-active-version rule.

- [x] **T-022** Schema: cases, and task_logs columns linking a log to its case/step/product `area:sql` `size:M`
  - Files: `supabase/migrations/026_cases.sql`, `types/database.ts`, `tests/sql/12_cases.sql`
  - Blocked by: T-021
  - Done when: `cases` + `case_status` as in the design; one open case per (tree, problem);
    `task_logs` gains `case_id, step_id, occurrence, product_id, product_amount, product_unit`
    (nullable, additive); `effective_case_logs` view exposes them per live record.
  - Result: `026_cases.sql` on dev; `test:sql` 13/13; all 25 migrations apply to a fresh DB and
    re-run. Two changes from the plan: (1) a new `effective_case_logs` view instead of widening
    `effective_task_logs` (013 runs before 026's columns exist, and re-runs on every migrate);
    (2) "no duplicate step work" can't be a unique index (a void must free the slot), so T-023
    enforces it under the tree lock. A trigger keeps a case's identity fixed and its plan the
    problem's treatment plan.

- [x] **T-023** `submit_task_log`: open cases, complete steps, check products `area:sql` `size:L`
  - Why: like bloom → set, a problem report → case must happen in the same transaction.
  - Files: `supabase/migrations/014_functions.sql` (submit/correct/void), `app/api/submit-log/route.ts`,
    `app/api/start-log/route.ts`, `lib/logToken.ts`, `tests/sql/13_case_submit.sql`
  - Blocked by: T-022
  - Done when: `problem_report_v1` opens a case on the problem's active plan (refuses
    `case_already_open`) and raises a tier-2 alert, tier-1 at severity ≥ 3; a log with
    case/step/occurrence is refused unless the case is open on this tree, the step is in its plan
    version and not done (`step_already_done`); product must be one of the step's and verified
    (`product_not_allowed`, `product_unverified`); `propose_close` moves the case to
    `closure_proposed`; void of a step log reopens the to-do; the token binds case/step/occurrence;
    no second live record for the same (case, step, occurrence) (`step_already_done`, checked
    under the tree lock; a void frees it); corrections carry the product columns; rollups
    unaffected (`tests/sql/04_*` passes).
  - Notes: changes the RPC signature — follow CLAUDE.md's prod-migration rule in the PR.
  - Result: case rules live in `027_case_logic.sql` (`case_check_submit` / `case_after_submit`
    / `case_check_correct` / `case_after_correct` / `case_check_void` / `case_after_void`),
    called from three small hooks in 014. Product comes from the treatment form and is copied,
    FK-checked, into `task_logs.product_*` (correction rows too). Inspections at severity ≥ 3
    and worse than before raise tier-1 `case_worsening` (rule S10); `propose_close` raises a
    tier-3 `case_closure_proposed`. The four case forms are seeded **inactive** (T-026 turns them
    on). `tests/sql/13_case_flow.sql`; token binds case/step/occurrence (`tests/unit/log-token.test.ts`).

- [x] **T-024** Manager case RPCs: resolve, keep treating, cancel, relapse `area:sql` `size:M`
  - Files: `supabase/migrations/027_case_logic.sql`, `tests/sql/13_case_flow.sql`
  - Blocked by: T-022
  - Done when: `manager_resolve_case`, `manager_continue_case`, `manager_cancel_case`,
    `manager_relapse_case` lock the tree row first, return error codes, are revoked from
    `PUBLIC, anon, authenticated`; workers can't resolve (S08).
  - Result: in `027_case_logic.sql` with T-023 (same branch): `manager_resolve_case`,
    `manager_continue_case`, `manager_cancel_case` (reason required), `manager_relapse_case`,
    plus `manager_open_case` (with an optional back-dated open — T-037 uses it). Resolving or
    cancelling closes the case's `case_*` alerts. Tested in `13_case_flow.sql`.

- [x] **T-025** `care_todos` view `area:sql` `size:L`
  - Files: `supabase/migrations/028_care_todos.sql`, `tests/sql/15_care_todos.sql`, `types/database.ts`
  - Blocked by: T-022
  - Done when: per the design (due_on, state, occurrences, `blocked_reason`, size class, doses);
    SQL tests: plan day offsets (master AT01-style), a voided step log reopens the to-do, a
    repeat step generates occurrences only to today+7, a resolved case drops its to-dos,
    unverified products block; `EXPLAIN ANALYZE` on demo data in the PR.
  - Result: `028_care_todos.sql`; `tests/sql/14_care_todos.sql` (offsets, today/overdue/upcoming,
    open-ended repeats to today+7, doses by size, the three blocked reasons, log/void/resolve/
    retired tree). Worst case on dev — a case on all 578 zone A trees, 8-step plan, 12.7k to-do
    rows — 172 ms execution; real reads filter by tree/zone. "Done" is checked against
    `task_logs` root rows directly (same rule as `effective_case_logs`, uses the index).

- [ ] **T-026** Task definitions + `problem_picker` / `product_picker` field types `area:worker-ui` `size:L`
  - Files: `supabase/seed/01_task_definitions.sql`, `types/database.ts` (TaskField),
    `components/worker/TaskFormRenderer.tsx`, `components/worker/ProblemPicker.tsx`,
    `components/worker/ProductPicker.tsx`, `lib/validation/fields.ts`, `app/api/task-definitions/route.ts`,
    `tests/unit/fields.test.ts`
  - Blocked by: T-021
  - Done when: `problem_report_v1`, `case_inspection_v1`, `treatment_application_v1` seeded;
    the app maps step kinds `inspect` → `case_inspection_v1`, `apply` → `treatment_application_v1`;
    pickers load options from the DB; product picker can be limited to a list of product ids
    and shows the dose for the tree's size; severity 1–4 picker with the TH level descriptions.

- [x] **T-027** Products import: normalise the register → `data/products.csv` → `products:sync` `area:ops` `size:M`
  - Files: `scripts/normalize-product-sheet.ts`, `scripts/sync-products.ts`, `scripts/productCsv.ts`,
    `data/products.csv`, `package.json` (script entry)
  - Blocked by: T-020
  - Done when: reads a CSV export of TH tab 4 (+ the register when T-041 lands); dry run prints
    adds/changes/retires, `-- --apply` writes; never sets `verified` from a blank "อัตราที่ไร่ใช้";
    works with `ENV_FILE`; for now `data/products.csv` holds the 17 products in TH tab 4, all
    `unverified`.
  - Result: 17 products from TH tab 4 in `data/products.csv` (none has a farm rate or doses
    yet). Category is guessed from the name; R011 (นูริช, Ca 7% B 1%) was set to `fertilizer`
    by hand. Hand fixes to category/form survive a re-normalise. Loaded on dev; a second
    `products:sync` is a no-op. `tests/unit/product-sheet.test.ts`.

- [ ] **T-028** Problems & plans import → `data/problems.csv`, `data/plan_steps.csv` → `plans:sync` `area:ops` `size:M`
  - Files: `scripts/normalize-plan-sheet.ts`, `scripts/sync-plans.ts`, `data/problems.csv`,
    `data/plan_steps.csv`, `package.json` (script entry)
  - Blocked by: T-021, T-027
  - Done when: TH tabs 2–3 → CSV ("สัปดาห์ 2" → offset 7; "6–7" → one step at 35 with a note;
    "#46 หรือ #47" → two ranked products; "-" → no product; step kind from the action (a product
    or "ใช้/พ่น/ทา" → `apply`, "ตรวจ/วัด/ประเมิน" → `inspect`, else `other`; list unsure ones); Trichoderma etc. without a register
    number reported, not invented); a changed plan is inserted as a new version and activated;
    dry run by default.

- [ ] **T-029** API: products & plans for managers `area:api` `size:M`
  - Files: `app/api/manager/products/route.ts`, `app/api/manager/products/[productId]/route.ts`,
    `app/api/manager/plans/route.ts`, `app/api/manager/plans/[planId]/route.ts`
  - Blocked by: T-020, T-021
  - Done when: `requireStaff()` everywhere; list/edit products and doses, verify via the RPC;
    read plans with versions; editing a plan creates a draft version and activating it is
    explicit; error codes only.

- [ ] **T-030** Manager page: products `area:manager-ui` `size:M`
  - Files: `app/(manager)/products/page.tsx`, `components/manager/ProductEditor.tsx`,
    `components/manager/ManagerBottomNav.tsx` (shared), `lib/client/queries.ts` (shared)
  - Blocked by: T-029
  - Done when: list with status filter (unverified first), edit rate/measure/doses, verify
    button disabled until complete, retire; phone width works.

- [ ] **T-031** Manager: cases on the tree page + farm-wide case list `area:manager-ui` `size:L`
  - Files: `app/(manager)/trees/[treeId]/page.tsx`, `components/manager/TreeCases.tsx`,
    `app/(manager)/cases/page.tsx`, `app/api/manager/cases/route.ts`,
    `app/api/manager/cases/[caseId]/route.ts`, `lib/client/queries.ts` (shared)
  - Blocked by: T-024, T-025
  - Done when: tree page shows open cases (problem, current severity, plan progress x/y, next
    to-do) and history; actions resolve / keep treating / cancel; case list filterable by zone,
    problem, severity, `closure_proposed` first; invalidates tree, case, to-do and alert queries.

- [ ] **T-032** Worker: report a problem from the tree page `area:worker-ui` `size:S`
  - Files: `app/(worker)/tree/[treeId]/page.tsx`
  - Blocked by: T-023, T-026
  - Done when: a "Report a problem" button opens `problem_report_v1`; a problem already open on
    the tree shows its case instead of a duplicate report.

- [ ] **T-033** Worker: to-dos on the tree page `area:worker-ui` `size:M`
  - Files: `components/worker/TreeTodos.tsx`, `app/api/trees/[id]/route.ts`,
    `app/(worker)/tree/[treeId]/task/[taskDefId]/page.tsx`, `lib/client/queries.ts` (shared)
  - Blocked by: T-025, T-032
  - Done when: after a scan, overdue/due to-dos are listed (action text, products + dose);
    tapping one opens the form bound to case/step/occurrence with the product picker limited;
    blocked to-dos show why and can't be opened; it disappears after submit.
  - Notes: T-032 owns `app/(worker)/tree/[treeId]/page.tsx`; this task only adds a `<TreeTodos/>`
    line to it, which is why it waits for T-032 (which itself waits for T-023 and T-026).

- [ ] **T-034** Worker "today" list `area:worker-ui` `size:M`
  - Files: `app/(worker)/scan/page.tsx`, `components/worker/TodayTodos.tsx`, `app/api/my-todos/route.ts`
  - Blocked by: T-025
  - Done when: scan page shows trees with due/overdue to-dos (worker's zones, else whole farm),
    nearest-row ordering; `requireWorker()`.

- [ ] **T-035** Manager to-do list `area:manager-ui` `size:M`
  - Files: `app/(manager)/todos/page.tsx`, `app/api/manager/todos/route.ts`,
    `components/manager/ManagerBottomNav.tsx` (shared)
  - Blocked by: T-025
  - Done when: filter by zone, state, problem; overdue first; counts aggregated in SQL; filters in
    the URL via `replaceQuery()`.

- [x] **T-036** Dictionary keys: problems, severity levels, cases, products, to-dos, new errors `area:i18n` `size:S`
  - Files: `lib/i18n/dictionary.ts`, `lib/i18n/labels.ts`
  - Blocked by: T-020
  - Done when: th / my / en for every new string and error code (`err_product_unverified`,
    `err_case_already_open`, `err_step_already_done`, …).
  - Result: every error code 024–027 return has an `err_` entry (a unit test reads the SQL
    and fails on a missing one); `alert_case_opened/_worsening/_closure_proposed`; labels for
    severity, case status, to-do state and blocked reason, size class and product status via
    `caseLabel(kind, code, lang)`. `err_locked_field` now covers the report's problem too.
    Problem names come from `problem_types.name_*` (DB), not the dictionary.

- [ ] **T-037** Open the first cases from the tree survey `area:ops` `size:S`
  - Why: the survey already records 39 trees with problems (21 root rot, 10 stunted, 5 borer…).
  - Files: `scripts/seed-cases-from-survey.ts`, `package.json` (script entry)
  - Blocked by: T-022, T-028
  - Done when: maps survey `problem` text → problem codes (unmapped values listed, not guessed:
    "ใบเหลือง" needs a human), dry run by default, opens cases at severity 1 dated the survey
    date, idempotent.

- [ ] **T-038** Load the farm-confirmed products & plans into production `area:ops` `size:S`
  - Files: `data/products.csv`, `data/problems.csv`, `data/plan_steps.csv`
  - Blocked by: T-027, T-028, T-040, T-041
  - Done when: CSVs regenerated from the filled-in TH workbook + register; `products:sync` and
    `plans:sync` applied with `ENV_FILE=.env.prod`; dry-run output attached to the PR.

- [ ] **T-039** Decide the future of the unused `assignments` table `area:sql` `size:S`
  - Files: `docs/features/tree-cases-and-care-plans.md`, maybe a migration
  - Blocked by: T-025
  - Done when: decision written down (keep for manual one-off to-dos, or drop).

## Farm decisions & data (owner / K. Nong — not code)

- [ ] **T-040** Fill in the TH sign-off workbook (tabs 1–5: ✓/✗, follow-up days, actual products, farm rates, doses by size) `area:farm`
  - Blocked by: —
  - Notes: `trees_data/ไร่ทิพย์วิมาน · ยืนยันแผนรักษาและผลิตภัณฑ์ (TH).xlsx`. Every check column is blank today.
- [ ] **T-041** Export the farm's full 59-product register as CSV `area:farm`
  - Blocked by: —
  - Notes: the TH workbook cites register numbers (#1…#55) but the register itself isn't in `trees_data/`.
- [ ] **T-042** Decide: does a reported problem start the plan immediately, or wait for manager approval? `area:farm`
  - Blocked by: —
  - Notes: TH tab 1 says immediately; the master's Workflow and `approval_required=1` say approve first.
- [ ] **T-043** Confirm tree size classes by age (default small 1–3, medium 4–6, large 7+ years) `area:farm`
  - Blocked by: —
- [ ] **T-044** List products that must not be mixed, or need a gap between them `area:farm`
  - Blocked by: —
- [ ] **T-045** Confirm the non-treatment plans (new trees 52 weeks, flowering, fruiting, post-harvest, routines) `area:farm`
  - Blocked by: T-040
  - Notes: only in the master draft; not in the TH sign-off.
- [ ] **T-046** Decide who sets severity (worker on report, or manager) `area:farm`
  - Blocked by: —

## Later

- [ ] **T-050** PINs for everyone: route manager/owner passwords through `toAuthPassword`, remove the ABC toggle `area:api` `size:M`
  - Files: `app/login/page.tsx`, `app/api/owner/managers/*`, `scripts/seed-users.ts`
  - Blocked by: —
  - Notes: waits on the owner's timing decision.
- [ ] **T-051** Alert: inactive tree (no logs in N days) `area:sql` `size:M`
  - Blocked by: —
- [ ] **T-052** Alert: set past its harvest window without a harvest `area:sql` `size:M`
  - Blocked by: —
- [ ] **T-053** Behavioural fraud checks (Layer 5: always-clean worker, volume spikes) `area:sql` `size:L`
  - Blocked by: —
- [ ] **T-054** Error monitoring (Sentry or similar) `area:ops` `size:S`
  - Blocked by: —
- [ ] **T-055** Verify a Supabase backup restore works `area:ops` `size:S`
  - Blocked by: —
- [ ] **T-056** Offline submission queue `area:worker-ui` `size:L`
  - Blocked by: —

- [ ] **T-057** Routines: daily/weekly zone-level work (master `Routine_Master`) `area:sql` `size:L`
  - Blocked by: T-025, T-045
  - Notes: zone/farm scope, not per tree — needs its own short design.
- [ ] **T-058** Product stock & expiry (master `Inventory`): deduct on application `area:sql` `size:L`
  - Blocked by: T-023
- [ ] **T-059** Stage plans: new trees (from planting), flower/fruit (from bloom sets), post-harvest; severe case blocks normal fertiliser (rule S01) `area:sql` `size:L`
  - Blocked by: T-025, T-045

---

## Done

Move nothing here by hand — a ticked box in its section is enough. This section lists what
existed before this file did, so nobody re-plans it:
worker QR/form flow, schema-driven forms, validation engine, sets (bloom → count → harvest),
corrections/voids, daily rollups, manager dashboard/alerts/workers/trees, 3-language UI,
PIN login for workers, real zone A trees + QR labels, farm geofence (#17), CI.
