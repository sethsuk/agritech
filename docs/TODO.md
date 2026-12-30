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
| Checkbox | `[ ]` open · `[x]` done (merged to `main`) · `[-]` dropped (say why in Notes) |
| ID | `T-NNN`, never reused or renumbered. New tasks take the next free number. |
| Tags | `area:` sql · api · worker-ui · manager-ui · i18n · tests · docs · ops · farm · `size:` S (< 2 h) · M (half day) · L (> 1 day — split it if you can) |
| Files | The parallel-safety contract. Name every file you expect to touch. Migrations name their number up front (e.g. `024_…`) so two branches never pick the same one. |
| Shared files | Exception to the rule above: `lib/client/queries.ts`, `lib/i18n/dictionary.ts`, `types/database.ts` and `ManagerBottomNav.tsx` collect small additions from many tasks. Parallel tasks may each *append* to them; rebase on `main` before the PR and resolve the conflict by keeping both sides. Never reorder or reformat them in a feature task. |
| Blocked by | **Required on every task** — IDs that must be **merged** (`[x]`) first, or `—`. Together these make the list a DAG: a task can't start until everything above it in the graph is done. A task is *ready* when it's open, unclaimed and all its blockers are `[x]`. `npm run todo` checks this for you. |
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
3. Create and **push immediately**: `git switch -c task/T-021-care-todos-view origin/main && git push -u origin HEAD`.
   (If the push is rejected because the branch exists, someone beat you to it — pick another.)
4. One task → one branch → one PR. PR title starts with the ID: `T-021: care_todos view`.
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

- [x] **T-001** Check prod has migrations 021–023 applied `area:ops` `size:S`
  - Why: #17 added `022_gps_accuracy.sql`; if prod wasn't migrated after deploy, submits fail.
  - Files: — (no code)
  - Blocked by: —
  - Done when: `ENV_FILE=.env.prod npm run db:migrate` has run since #17 deployed and a
    test submission on prod succeeds.

- [x] **T-002** Bring `dev` up to `main` (or delete it) `area:ops` `size:S`
  - Why: `dev` is 12 commits behind and has nothing of its own; people keep checking it out.
  - Files: — (branch only)
  - Blocked by: —
  - Done when: `git rev-list --count origin/dev..origin/main` is 0, or `dev` is deleted.

- [ ] **T-003** Decide on the `manual` branch (user manual + screenshots) `area:docs` `size:S`
  - Why: 2 unmerged commits from 24 Nov; screenshots predate the review fixes.
  - Files: the manual's files on that branch
  - Blocked by: —
  - Done when: merged with refreshed screenshots, or closed with a note why.

- [ ] **T-091** Re-tier a problem's alert when a supervisor changes its severity `area:sql` `size:S`
  - Why: `manager_case_action` `set_severity` leaves the report's `problem_reported` alert at
    its original tier (a level-1 report raised to 4 stays tier 2).
  - Files: `supabase/migrations/024_problems.sql`, `tests/sql/10_problem_cases.sql`
  - Blocked by: —
- [x] **T-092** Block Submit while a photo is still uploading `area:worker-ui` `size:S`
  - Why: submitting mid-upload saves the log without the photo (`PhotoCapture` keeps its
    uploading state to itself).
  - Files: `lib/client/usePhotoUploads.ts`, `components/worker/PhotoCapture.tsx`, `PhotoSet.tsx`,
    `TaskFormRenderer.tsx`, the task page, `app/(worker)/zone-spray/page.tsx`,
    `lib/i18n/dictionary.ts`, `tests/e2e/bug-problems.spec.ts`
  - Blocked by: —
  - Result: it also lost the 2nd–10th photo of a problem report and the 2nd–4th of a zone spray,
    not only optional ones. Submit now waits (`usePhotoUploads`), and so does the Back dialog's Save.
- [x] **T-099** Audit (Dec 2026) — security: read-only RLS, own fraud alerts, zone undo, guards `area:api` `size:M`
  - Why: the audit found supervisors could skip the app's checks through the database API
    (011's write policies), dismiss fraud alerts about their own work, and undo other zones'
    sprays; the wipe/test scripts and SKIP_VALIDATION had no production guard.
  - Files: `supabase/migrations/011_rls_policies.sql`, `043_read_only_policies.sql`,
    `tests/sql/05_security_hardening.sql`, `app/api/manager/alerts/route.ts`, the alerts page,
    `app/api/zone-sprays/…`, `app/api/zone-routines/route.ts`, `app/api/trees/[id]/route.ts`,
    `app/api/task-definitions/route.ts`, `app/api/manager/trees/route.ts`, `app/api/start-log`,
    `app/api/submit-log`, `lib/validation/skip.ts`, `scripts/devDbGuard.ts`, `scripts/reset-db.ts`,
    `scripts/test-sql.ts`, `tests/unit/api-gates.test.ts`, `tests/e2e/staff-hierarchy.spec.ts`
  - Blocked by: —
  - Done when: `tests/sql/05` asserts no write policy; `api-gates.test.ts` passes; the e2e
    out-of-zone test passes; prod migrated with 043.
- [x] **T-100** Audit — correctness: doers on corrections, "Who did it" freshness, LINE text, stale screens, bloom count `area:sql` `size:M`
  - Why: a record naming a since-deactivated worker can't be corrected; a new worker is missing
    from "Who did it" for minutes; the LINE message has an empty problem slot; some screens
    show old data after a save; the dashboard's "trees to check" count can cap at 1000.
  - Files: `supabase/migrations/014_functions.sql`, `034_zone_spray_hardening.sql`, `044_audit_fixes.sql`,
    `tests/sql/34_audit_fixes.sql`, `types/database.ts`, `app/api/task-definitions/route.ts`,
    `lib/client/queries.ts`, the task page, the sorting page, the dashboard page,
    `app/api/manager/overview/route.ts`, `app/api/manager/plans/route.ts`, `lib/i18n/dictionary.ts`,
    the worker/staff create and edit screens (they refresh "Who did it")
  - Blocked by: T-099 (stacked on it)
  - Result: also `manager_set_failed` re-reads the set under the tree lock, and a zone spray
    re-checks each treatment step under the lock. Prod needs 044 **before** this deploys.
- [x] **T-101** Audit — speed: fewer sequential round trips on the worker tree page `area:api` `size:S`
  - Files: `app/api/trees/[id]/route.ts`, `lib/server/stepProducts.ts`, `lib/qrLabel.ts`, `lib/auth/gate.ts`
  - Blocked by: T-100 (stacked on it)
  - Result: the tree page's lookups run in one parallel batch (≈7 → 4 sequential trips);
    `getSession()` verifies the login token locally (`getClaims`, ES256 keys on both projects)
    instead of an Auth round trip on every request, reading deactivation from `workers.active`;
    the QR library loads only when a label is downloaded.
- [x] **T-102** Audit — cleanup: dead code, unused packages, out-of-date docs `area:docs` `size:S`
  - Files: `CLAUDE.md`, `docs/design-system.md`, `package.json`, `components/VarietyName.tsx`,
    `app/api/manager/todo-assignments/…`, `lib/i18n/dictionary.ts`, `lib/time.ts`,
    `app/api/manager/work/route.ts`, `app/api/zone-sprays/route.ts`
  - Blocked by: T-099, T-100, T-101 (it touches the same files; run it last)
  - Result: removed `VarietyName.tsx`, `leaflet`/`react-leaflet`, the `todo-assignments` route
    and the "assigned to you" marks on /today, 9 unused dictionary keys, the report form's
    dead `problem_already_*` branches; `mondayOf`/`bkkDayStart` moved to `lib/time.ts`; CLAUDE.md
    (018, sets since 041) and design-system.md brought up to date. Left in SQL on purpose
    (removing them needs a prod migration for no user-visible gain): `submit_problem_report`
    (029), `v_new_case` and the `merged` field in `submit_task_log`.
- [ ] **T-103** Generate `types/database.ts` from the schema (`supabase gen types`) `area:tests` `size:L`
  - Why: every table declares `Relationships: []`, so embeds are untyped (13 `as unknown as`
    casts) and some RPC return types are wrong (`today_plan_trees`). Found by the Dec 2026 audit.
  - Files: `types/database.ts`, the routes with casts
  - Blocked by: T-102
  - Notes: the local stack (T-104) can generate them without touching dev or prod:
    `npx supabase gen types typescript --local` after `npm run db:local`.
- [x] **T-105** Login: a tap before the page's code has loaded must never put the PIN in the web address `area:worker-ui` `size:S`
  - Why: the form had no `method`, so a browser submitting it by itself would go to
    `/login?username=…&password=…`, kept in the phone's history. Seen in an e2e run (T-092).
  - Files: `app/login/page.tsx`, `tests/e2e/auth.spec.ts`
  - Blocked by: —
  - Done when: submitting with JavaScript off or not yet loaded never puts either field in the address.
  - Result: `method="post"`. **Production was never affected** (checked 25 Dec 2026): its login page
    is prebuilt without the form, which only appears once the code has loaded. Only the dev server
    sends the form early; this keeps it safe if the page is ever rendered on the server.
- [x] **T-104** Local Supabase test database for the e2e and SQL tests `area:tests` `size:M`
  - Why: the dev project is on the free tier, whose CPU is throttled after heavy use — a full e2e
    run took ~50 min and, after a few runs, failed on timeouts (Dec 2026: ~9× slower).
  - Files: `supabase/config.jsonc`, `supabase/.gitignore`, `scripts/local-db.ts`,
    `scripts/devDbGuard.ts`, `scripts/test-sql.ts`, `scripts/seed-users.ts`, `scripts/reset-db.ts`,
    `playwright.config.ts`, `tests/e2e/global-setup.ts`, `tests/e2e/global-teardown.ts`,
    `tests/e2e/helpers.ts`, `tests/e2e/bug-05-06-16-dashboard.spec.ts`, `tests/sql/_prelude.sql`,
    `tests/sql/32_doers.sql`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `.gitignore`,
    `package.json`, `package-lock.json`, `CLAUDE.md`
  - Blocked by: T-099, T-102 (stacked on their branches — `devDbGuard.ts`, `package.json`)
  - Done when: `npm run db:local` builds the stack from scratch; `npm run test:sql:local` and
    `npm run test:e2e:local` pass; the dev-project commands behave as before.
  - Notes: reusing sign-ins across tests (Playwright `storageState`) was looked at again and
    left out: refresh-token rotation (the reason in `tests/e2e/helpers.ts`) and `signOut()`'s
    global scope (two tests sign out `manager` / `worker1`, which would end every saved session)
    still apply, and locally a sign-in costs ~1 s, so it would save ~2 min of a ~10 min run.

## Feature: tree problems, treatment to-dos, zone watering

Design: CLAUDE.md "Problems — report → treat → check → close". This **replaced** the earlier
products/plans/cases design (`docs/features/tree-cases-and-care-plans.md`, tasks T-020–T-039,
built on `dev` and archived as tag `archive/ben-dev-2026-12-05`) after the farm answered the
confirmation sheet and the owner ruled: plans start immediately, no prescribed doses, crew
lead = a manager account, grouped problem list, fixed check days.

- [x] **T-080** Problems PR A: schema, seeds, RPCs, field types, worker screens `area:sql` `size:L`
  - Blocked by: —
  - Result: #23 — `024_problems.sql`, `supabase/seed/03_problems.sql`, `/today`, tree-page
    problems, zone watering; per-tree watering and pest inspection retired.
- [x] **T-081** Problems PR B: manager case list + case page `area:manager-ui` `size:L`
  - Files: `app/(manager)/problems/…`, `app/api/manager/problems/…`, `app/api/manager/todo-assignments/…`
  - Blocked by: T-080
  - Done when: list filterable by zone, group, severity, ready-to-close, overdue; case page with
    timeline (photos), severity / diagnosis / extend / close (photo) / reopen through
    `manager_case_action`, assign to-dos; tree page problems card; alerts open the case;
    dashboard tiles (open problems, ready to close, overdue to-dos).
- [x] **T-082** Before/after photo comparison on a case `area:manager-ui` `size:M`
  - Blocked by: T-081
- [x] **T-083** "Treated on time" per worker (due vs on time / late / overdue), in SQL `area:sql` `size:M`
  - Blocked by: T-081
- [x] **T-084** Open cases for the survey's 39 problem trees `area:ops` `size:S`
  - Blocked by: T-080 on prod
  - Done when: survey problem text → problem types mapping shown to the owner; dry run; applied to prod with approval.
  - Notes: `scripts/open-survey-cases.ts` (PR C). Dry run: 34 cases (21 root rot, 10 stunting,
    3 not sure); the 5 borer trees are marked แก้ไขแล้ว and skipped.
  - Done on prod: 34 cases opened by a supervisor via `manager_open_case` (checked 2026-12-07).
- [ ] **T-085** Reference photos per problem type in the picker `area:worker-ui` `size:M`
  - Blocked by: T-087 (the farm's own photos — the SOP's web images aren't usable)
- [ ] **T-086** Richer follow-up check (lesion size, new lesions, leaf drop…) `area:worker-ui` `size:M`
  - Blocked by: the farm confirming which items they want
- [x] **T-094** Zone A map: every tree as a dot, problem trees in red `area:manager-ui` `size:M`
  - Why: the crew lead (supervisor) sees where the problem trees are and walks straight to
    them (farm request, Dec 2026, with the farm's own drawn map of zone A as the reference:
    `docs/features/assets/zone-a-farm-map.jpg`).
  - Files: `app/(manager)/map/page.tsx`, `components/manager/ZoneMap.tsx`,
    `lib/derived/zoneMap.ts`, `app/(manager)/problems/page.tsx` (the phone's way to the map),
    `ManagerBottomNav.tsx` (desktop tab), `lib/i18n/dictionary.ts`,
    `tests/unit/zone-map.test.ts`, `tests/e2e/manager-map.spec.ts`.
  - Blocked by: —
  - Done when: all of zone A (AL, AR, AN) shows one dot per active tree, laid out like the
    farm's map (AL rows left of the road, AR right, AN on its diagonal), each row labelled
    (`AL1`…); trees with a live problem case are red, the rest neutral; tapping a dot opens
    the tree / its case; works on a phone; zone D/E can come later.
  - Notes: a **schematic from `row_num` / `position`**, not `lat`/`long` (per-tree GPS is too
    rough). No new API: it reuses the Trees and Problems queries. Follow-ups if the farm asks:
    severity shades / overdue, zones D and E, a "you are here" dot.

- [x] **T-106** One form that records every treatment done on a tree `area:worker-ui` `size:M`
  - Why: zone D (25 Dec 2026) had 53 problems with an overdue treatment on only 19 trees, and only
    4 treatments recorded: one form per problem asks for the same people and photo 3–4 times a tree.
  - Files: `supabase/migrations/045_tree_treatments.sql`, `tests/sql/35_tree_treatments.sql`,
    `app/api/submit-treatments/route.ts`, `app/api/submit-log/route.ts`, `app/api/start-log/route.ts`,
    `lib/server/logSubmission.ts`, `lib/logToken.ts`, `app/(worker)/tree/[treeId]/treat/page.tsx`,
    `app/(worker)/tree/[treeId]/page.tsx`, the task page, `components/worker/GpsChip.tsx`,
    `lib/client/useGpsFix.ts`, `lib/client/submitForm.ts`, `tests/e2e/bug-problems.spec.ts`
  - Blocked by: —
  - Done when: a tree with several treatments due offers one form; each ticked treatment becomes an
    ordinary treatment of its own problem; nothing is saved twice or half-saved.
  - Notes: prod needs `045` (`db:migrate`) with the deploy — the form's save fails without it.
- [x] **T-107** First treatments get days before they're overdue; one sunburn first step `area:sql` `size:S`
  - Why: a plan starts the moment a report is sorted, so every first treatment was "overdue" the next
    morning and the word stopped meaning anything (zone D, 25 Dec 2026: 64 overdue to-dos). 11 of
    them were the sunburn plan's young-trees-only shade netting, asked of every sunburnt tree.
  - Files: `supabase/migrations/024_problems.sql`, `025_problem_reports.sql`,
    `034_zone_spray_hardening.sql`, `042_report_sorting.sql` (edited in place, re-applied by
    `db:migrate`), `supabase/seed/03_problems.sql`, `04_problems_my.sql`,
    `tests/sql/36_first_treatment_grace.sql`, `app/api/worker/today/route.ts`,
    `app/api/manager/work/route.ts`, `components/worker/CaseTodoLink.tsx`
  - Blocked by: T-106 (stacked on its branch)
  - Done when: a first treatment shows at once as "do by …" and is overdue only after its days are up,
    the same on /today, the dashboard, the Staff page and on-time rates; sunburn has one first step.
  - Notes: 3 days (`problem_steps.grace_days`, set at the end of seed `03`) is a starting value — the
    farm may choose another. Prod needs `db:migrate` right after the deploy.
- [x] **T-108** Problem dates say when to do the work; no Thai text in the Burmese app `area:manager-ui` `size:S`
  - Why: since T-107 the supervisor's tree page said "Next treatment 28 Dec" for a treatment that can
    be done today (28 Dec is its last day), and never said when a problem was overdue; the severity
    follow-up's Burmese text was Thai.
  - Files: `supabase/migrations/024_problems.sql`, `025_problem_reports.sql` (edited in place,
    re-applied by `db:migrate`), `components/manager/CaseStatusBadge.tsx`,
    `app/(manager)/trees/[treeId]/page.tsx`, `app/(manager)/problems/[caseId]/page.tsx`,
    `app/api/manager/trees/[treeId]/route.ts`, `tests/sql/36_first_treatment_grace.sql`,
    `tests/e2e/bug-problems.spec.ts`
  - Blocked by: T-107
  - Done when: the tree page, problems list and problem page say "do by …" / "due today" /
    "overdue …" alike, and no `case_todos` text is Thai under `_my`.
  - Notes: works before `db:migrate` too (the badges then keep the old wording), so the order of
    deploy and migrate doesn't matter. The farm manual's step 4 explains the old wording: update it
    once this is live.
- [x] **T-109** The bell shows the work that needs doing; problem plans show calendar dates `area:manager-ui` `size:M`
  - Why: the farm looked in the bell for overdue work (Dec 2026) and found 19 "new report" alerts, all
    already dealt with. In the plan preview "วันที่ 42" (day 42) read as a date.
  - Files: `supabase/migrations/046_sorted_report_alerts.sql`, `app/(manager)/alerts/page.tsx`,
    `components/manager/BellWork.tsx`, `ExpandList.tsx`, `PlanPreview.tsx`, `lib/derived/bellWork.ts`,
    `app/api/manager/alerts/route.ts`, `app/api/manager/problems/reports/[logId]/route.ts`,
    `app/(manager)/problems/**`, `app/(manager)/work/page.tsx`, `app/(manager)/trees/[treeId]/page.tsx`
  - Blocked by: T-108 (stacked on its branch)
  - Done when: the Open tab lists overdue work, then work due today, then reports waiting to be
    identified; work with days left stays out; an identified report's alert is closed and can't be
    reopened; the plan preview and problem page show dates, not day numbers.
  - Notes: works before `db:migrate` (the old alerts just stay open until it runs). Update the farm
    manual once this is live.
- [ ] **T-110** A voided urgent report leaves its alert in the bell, linking to a page that isn't there `area:sql` `size:S`
  - Why: `void_task_log` keeps every tier-1 alert (so voiding can't erase evidence of fraud), and a
    severity 3–4 report's alert is tier 1. Found by reading the code while doing T-109.
  - Files: `supabase/migrations/014_functions.sql`, `tests/sql/31_report_sorting.sql`
  - Blocked by: T-109
  - Done when: voiding a report that was never identified closes its `problem_reported` alert, whatever its tier.
- [x] **T-111** In Burmese the "do by" badge squeezed the problem name on a phone `area:manager-ui` `size:S`
  - Why: the Burmese badge is about 210 px wide; beside it the problem name was cut to a letter or two
    on the supervisor's tree page, and shortened on `/problems`. Found while retaking the manual's pictures.
  - Files: `app/(manager)/trees/[treeId]/page.tsx`, `app/(manager)/problems/page.tsx`,
    `components/manager/CaseStatusBadge.tsx`, `tests/e2e/bug-problems.spec.ts`
  - Done when: the badge moves under the name when both don't fit, in every language; the name is never cut off by it.
- [x] **T-112** In Burmese the bottom menu's labels overlapped and the top bar was wider than a small phone `area:manager-ui` `size:S`
  - Why: labels too long for one line had their two lines on top of each other and off-centre; the top bar
    was 6 px wider than a 360 px screen, so every supervisor page slid sideways. Found while retaking the manual's pictures.
  - Files: `components/manager/ManagerBottomNav.tsx`, `components/manager/MyWorkLink.tsx`, `app/(manager)/layout.tsx`,
    `lib/i18n/dictionary.ts`, `tests/e2e/bug-ux-heuristics.spec.ts`
  - Done when: labels are centred with their lines apart, and no page is wider than a 360 px phone, in every language.
- [x] **T-113** In English, a bloom stage's warning box was headed "Avoid" even when it says what to do `area:worker-ui` `size:S`
  - Why: the Thai and Burmese headings mean "take care". Under "Avoid", three stages read backwards, e.g.
    "Cut damaged and bent fruit as the natural drop happens". Found while writing the blooming manual.
  - Files: `lib/i18n/dictionary.ts`
  - Done when: the English heading is "Take care"; the farm's own text is unchanged.
- [ ] **T-039** Drop the unused `assignments` table (to-do assignment is `todo_assignments`) `area:sql` `size:S`
  - Blocked by: —

## Farm decisions & data (owner / K. Nong — not code)

Answered in the confirmation sheet (5 Dec): plans start immediately (T-042); the crew lead
sets severity (T-046) and uses a manager account; no tree-size classes (T-043) and no
mixing list (T-044) — both dropped; doses deferred to "the next phase". Non-treatment plans
(T-045: new trees, flowering…) are on hold.

- [ ] **T-087** Farm: steps for sunburn, fruit rot, leafhopper and scale; a plan for alkaline soil `area:farm`
  - Blocked by: —
- [ ] **T-088** Farm: review the draft steps in the app (only root rot weeks 1–5 are confirmed) `area:farm`
  - Blocked by: —
- [ ] **T-089** Farm: who is the crew lead (for their manager login) `area:farm`
  - Blocked by: —
- [ ] **T-090** Farm: their own reference photos per problem `area:farm`
  - Blocked by: —
- [ ] **T-095** Farm: confirm the bloom → harvest guide's 9 stages — names, the "looks like" lines (drafted by us), what to do and avoid `area:farm`
  - Blocked by: —
  - Seed: `supabase/seed/06_growth_stages.sql` (all `confirmed = FALSE`, so the app shows "draft")
- [ ] **T-096** Farm: one photo per growth stage (shown on the stage cards, `public/stages/<id>.jpg`) `area:farm`
  - Blocked by: —
- [ ] **T-097** Farm: confirm the ribbon colours and their order (draft: red = most advanced → yellow → blue → white) `area:farm`
  - Blocked by: —
  - One place in code: `lib/ribbons.ts`; the ribbon form's options in seed 01 follow it
- [ ] **T-098** Farm: is the maturity check (approve harvest / not yet) always the supervisor? `area:farm`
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
  - Why: a server error is only visible in Vercel's logs if someone goes looking.
  - Blocked by: the owner — decided against it for now (25 Dec 2026): overkill for ~15 people
    who can say when something breaks.
- [ ] **T-055** Verify a Supabase backup restore works `area:ops` `size:S`
  - Why: prod holds real farm records.
  - Blocked by: the owner — not needed for now (25 Dec 2026).
  - Notes: Supabase's daily backups cover the database only, not the photos in Storage
    (267 files, 62 MB on that day).
- [ ] **T-056** Offline submission queue `area:worker-ui` `size:L`
  - Blocked by: —

- [ ] **T-057** More zone routines beyond daily watering (master `Routine_Master`) `area:sql` `size:M`
  - Blocked by: owner opting in
  - Notes: `zone_routine_logs.routine` (024) is the place — add a value and its UI.
- [ ] **T-058** Product stock & expiry (master `Inventory`): deduct on application `area:sql` `size:L`
  - Blocked by: owner opting in (out of scope for now)
- [ ] **T-059** Stage plans: new trees (from planting), flower/fruit (from bloom sets) `area:sql` `size:L`
  - Blocked by: owner (on hold)
  - Notes: post-harvest is done (030 care plans) — a new plan type is a seed edit (`05_care_plans.sql`) plus, if it starts automatically, a trigger like `maybe_start_post_harvest`.
- [x] **T-093** Farm: confirm the post-harvest plan's A–D group meanings, and whether PH-08 (insect checks) should repeat `area:farm`
  - Notes: answered Dec 2026 — A healthy · B early mild disease · C moderate, several diseases · D severe, watch closely; PH-08 re-checks 7 days after each spray until clear.

---

## Done

Move nothing here by hand — a ticked box in its section is enough. This section lists what
existed before this file did, so nobody re-plans it:
worker QR/form flow, schema-driven forms, validation engine, sets (bloom → count → harvest),
corrections/voids, daily rollups, manager dashboard/alerts/workers/trees, 3-language UI,
PIN login for workers, real zone A trees + QR labels, farm geofence (#17), CI.
