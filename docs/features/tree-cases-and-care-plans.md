# Products, problem cases & care plans — design

Status: **proposed** (2026-12-04). Built by tasks `T-020`…`T-039` in `docs/TODO.md`.

## Sources

The farm's plan lives in three spreadsheets in `trees_data/` (gitignored — raw farm files):

| File | What it is |
|---|---|
| `จาก GPT.xlsx` | The original written master plan (prose + tables). Background only. |
| `Thipwiman_Master_Data.xlsx` | The same plan as structured tables — **v1.0 DRAFT**. Our data model follows its `Schema`, `Workflow`, `Rules` and `Acceptance_Tests` sheets. |
| `ไร่ทิพย์วิมาน · ยืนยันแผนรักษาและผลิตภัณฑ์ (TH).xlsx` | The farm's **sign-off form** for the treatment part of the master: problems T01–T08, their week-by-week plans, and the farm's own registered products (#1…#59) with rates. **Not filled in yet.** |

Only data confirmed in the TH workbook (or a later confirmed export) goes to production. The
master's draft rows may be loaded into dev as examples. The farm's full 59-product register is
not in any of these files yet (T-041).

## What we're building

1. **Products** — the farm's register: fertilisers, fungicides, insecticides, bio-products, with
   label rate, the farm's own rate and per-tree dose by tree size, re-use interval, max uses,
   pre-harvest interval. A product is **unverified** until the farm confirms its rate; an
   unverified product can never be prescribed to a worker (master rule S02).
2. **Problem types** — T01 root rot, T02 stem/collar rot, T03 leaf & branch disease, T04
   stunting, T05 stem borer, T06 burrowing animals, T07 nutrient deficiency, T08 soil & water.
   Data, not code: new problems are rows.
3. **Cases** — one problem on one tree, from report to closure, with a severity level 1–4.
4. **Plans** — a numbered sequence of steps per problem ("day 0: inspect roots, stop
   fertiliser · day 7: apply #46 or #47 · …"), counted from an **anchor** date. Treatment plans
   anchor on the case's open date. Later, stage plans anchor on the planting date (new trees,
   52 weeks) or a bloom date (flower/fruit plans — the app already has bloom *sets*).
5. **To-dos** — what each tree needs today, **derived** from open cases × plan steps × the logs
   already submitted. Doing the work (submitting the log) is what ticks a to-do off.

## Principles (from CLAUDE.md)

- Fixed shape → real columns and FKs; JSONB only for `task_definitions.fields` / `form_data`.
- Derived state is computed on read: no job writes to-do rows, so nothing drifts, and a
  corrected or voided log reopens its to-do automatically.
- Logs stay append-only and are the source of truth. Every write goes through an RPC that locks
  the tree row first.
- All days are Bangkok calendar days.

## Data model

### Products (`024`)

```
products
  product_id      TEXT PK           -- the farm register number, e.g. 'R046' (#46 → R046)
  name            TEXT NOT NULL     -- as on the farm's register (Thai brand name)
  generic_name    TEXT              -- active ingredient / formula, e.g. 'Fosetyl-Aluminium 80%'
  category        product_category NOT NULL   -- fertilizer | fungicide | insecticide | bio | soil_amendment | other
  form            product_form NOT NULL       -- powder | liquid | granule | flake
  label_rate      TEXT              -- reference text from the label, never shown as an instruction
  farm_rate       TEXT              -- the farm's mix, e.g. '40 g / 20 L'
  measure_hint    TEXT              -- '≈ 3 ช้อนแกง' — so workers need no scale
  mixing_method   TEXT
  interval_days   INTEGER           -- min days between uses on one tree
  max_applications INTEGER          -- per case / season (NULL = no limit)
  phi_days        INTEGER           -- pre-harvest interval
  rei_hours       INTEGER           -- re-entry interval
  group_code      TEXT              -- FRAC/IRAC group, for rotation rules later
  status          product_status NOT NULL DEFAULT 'unverified'  -- unverified | verified | retired
  verified_by / verified_at
  notes, created_at, updated_at

product_doses                     -- how much per tree, by tree size
  product_id      TEXT FK products
  size_class      tree_size_class   -- small | medium | large
  amount          NUMERIC NOT NULL
  unit            TEXT NOT NULL     -- 'L of mix' | 'kg' | 'g'
  PRIMARY KEY (product_id, size_class)
```

- **Size class is derived** from the tree's age (`planted_date`): defaults small 1–3 y, medium
  4–6 y, large 7 y+ — the TH workbook asks the farm to confirm (T-043). Decided in T-020: the
  thresholds live in one SQL function, `tree_size_class_for(planted_date, on)`, used by every
  query; a confirmed change is a new migration replacing it (no settings table or env var —
  SQL views need it, and it changes about once).
- Changing a verified product's rate, measure, mixing method or any dose sends it back to
  `unverified` (triggers), so a changed rate is always re-confirmed by a person.
- A product can be `verified` only with `farm_rate` and all three doses filled (CHECK in the
  verify RPC; master rule S02 / acceptance test AT03).
- Stock / inventory movements (master `Inventory`) are **later** (T-058).

### Problems, plans, steps (`025`)

```
problem_types
  problem_code    TEXT PK           -- 'T01'
  name_th TEXT NOT NULL, name_my, name_en   -- my/en fall back to Thai until translated
  symptoms_th, closure_criteria_th TEXT    -- shown to workers & managers
  default_followup_days INTEGER     -- from the TH tab 2 "ตรวจติดตามทุกกี่วัน"
  active          BOOLEAN NOT NULL DEFAULT TRUE

plans                               -- one row per *version* of a plan
  plan_id         TEXT              -- 'T01', later 'NEW_52W', 'FLOWER', 'FRUIT', 'POST'
  version         INTEGER
  anchor          plan_anchor NOT NULL   -- case_opened | planted | bloom | harvest_end
  problem_code    TEXT FK problem_types NULL   -- set for treatment plans
  status          plan_status NOT NULL   -- draft | active | retired
  created_by / created_at
  PRIMARY KEY (plan_id, version)
  UNIQUE (plan_id) WHERE status = 'active'     -- one live version

plan_steps
  step_id         UUID PK
  plan_id, version  FK plans
  step_code       TEXT NOT NULL     -- 'T01-02' (stable across versions)
  offset_day      INTEGER NOT NULL  -- days after the anchor (week 2 = 7)
  repeat_every_days INTEGER NULL    -- optional: repeat this step …
  repeat_count    INTEGER NULL      -- … this many more times (NULL with repeat = until case closes)
  action_th TEXT NOT NULL, action_my, action_en   -- what to do (my/en fall back to Thai)
  kind            plan_step_kind NOT NULL   -- inspect | apply | other; the app maps a kind to its form
  photo_required  BOOLEAN NOT NULL
  approval_required BOOLEAN NOT NULL DEFAULT FALSE   -- see open question Q1
  UNIQUE (plan_id, version, step_code)

plan_step_products                  -- "#46 or #47": the allowed products, in preference order
  step_id         UUID FK plan_steps
  product_id      TEXT FK products
  rank            SMALLINT
  PRIMARY KEY (step_id, product_id)
```

**Versioning** (master acceptance test AT09): editing a plan creates a new *draft* version;
`activate_plan(plan, version)` makes it live and retires the previous version in one
transaction; `retire_plan` takes a plan out of use. Active and retired versions are **frozen**
(triggers refuse edits to their steps and step products, and deleting them), and status only
moves forward. A case keeps the version it was opened with. At most one active version per plan
and one active treatment plan per problem.

**Step kinds instead of task definitions** (decided in T-021): a step says *what kind* of work
it is — `inspect`, `apply` or `other` — and the app maps each kind to its form
(`case_inspection_v1`, `treatment_application_v1`, a plain checklist). This keeps plan data free
of form ids, so plans can be imported before the forms exist. Only `apply` steps carry products
(`activate_plan` refuses otherwise); an `apply` step with no product yet (e.g. Trichoderma, not
in the register) is allowed and comes back as a warning — its to-do shows as blocked.

### Cases (`026`)

```
cases
  case_id         UUID PK
  tree_id         TEXT FK trees
  problem_code    TEXT FK problem_types
  plan_id, plan_version  FK plans     -- pinned when the case opens
  status          case_status NOT NULL  -- open | closure_proposed | resolved | cancelled
  opened_at       TIMESTAMPTZ NOT NULL   -- the plan's anchor
  opened_by       UUID FK users
  opened_severity SMALLINT NOT NULL CHECK (1..4)
  source_log_id   UUID FK task_logs NULL  -- the problem report
  closed_at, closed_by, close_note
  reopens_case_id UUID FK cases NULL      -- a relapse is a new case pointing at the old one
  UNIQUE (tree_id, problem_code) WHERE status IN ('open','closure_proposed')
```

- **Current severity is derived**: the latest effective case inspection log's severity, else
  `opened_severity`. Levels (TH tab 1): 1 starting · 2 moderate (re-check ≤ 3 d) · 3 severe
  (manager now, check daily) · 4 critical (stop fertiliser & flowering).
- `status` is lifecycle, written only by RPCs (like `sets.closed_at`): workers propose closure,
  only managers resolve (master rule S08, acceptance test AT10).

### Logs link to the work they complete (`026`)

New nullable columns on `task_logs` (fixed shape → columns, not `form_data`):

```
case_id         UUID FK cases
step_id         UUID FK plan_steps
occurrence      SMALLINT          -- 0 for the first due date, 1.. for repeats
product_id      TEXT FK products  -- what was actually applied
product_amount  NUMERIC
product_unit    TEXT
```

One live record per (case, step, occurrence), master rule S04 (no duplicate work), is enforced
by `submit_task_log` under the tree lock, not by an index: a voided record must free its slot.
The `effective_case_logs` view (026) gives one row per live case record with its current
product; read it instead of joining `task_logs` yourself (`effective_task_logs` can't carry
these columns because 013 runs before 026).

`submit_task_log` checks, in the same transaction: the case is open on this tree, the step
belongs to the case's plan version, the occurrence isn't already done, and the product is one of
the step's products **and verified** (else `{error: "product_unverified"}`).

### New task definitions & field types

| task_def_id | Used for | Fields |
|---|---|---|
| `problem_report_v1` | worker finds a problem → **opens a case** (like bloom opens a set) | `problem` (`problem_picker`), `severity` 1–4, photo always |
| `case_inspection_v1` | inspection steps | `severity` 1–4, `propose_close` toggle, note |
| `treatment_application_v1` | product steps | `product_id` (`product_picker`, limited to the step's products), `product_amount`, `product_unit` (L/kg/g) |
| `case_checklist_v1` | `other` steps | `done` toggle, note |

As built (T-023): field ids are `problem_code`, `severity` ("1"–"4"), `propose_close`,
`product_id`/`product_amount`/`product_unit`, `done`. All four are seeded **inactive** with
photo `always`; T-026 adds the two widgets and switches them on. The case, step and occurrence
come from the signed form token (`start-log` binds them), never from the request body. The
product is copied, FK-checked, from `form_data` into `task_logs.product_*` on submit and on
correction rows. Alerts: `case_opened` (tier 1 at severity ≥ 3, else tier 2),
`case_worsening` (tier 1 — inspection at ≥ 3 and worse than before, rule S10),
`case_closure_proposed` (tier 3); resolving or cancelling a case closes them. Manager RPCs
(T-024, `027_case_logic.sql`): `manager_open_case` (optionally back-dated, for T-037),
`manager_resolve_case`, `manager_continue_case`, `manager_cancel_case` (reason required),
`manager_relapse_case`.

Two new field types, `problem_picker` and `product_picker`: options come from the DB, not from
the field JSON, so `lib/validation/fields.ts` validates them against the tables (via the RPC).

## To-dos — the `care_todos` view (`028`)

For every case with status `open` or `closure_proposed`, on an `active` tree, and every step of
its pinned plan version, and every occurrence `k` (0, or 0..repeat_count):

```
due_on = (anchor AT TIME ZONE 'Asia/Bangkok')::date + offset_day + k * repeat_every_days
done   = a row in effective_case_logs with this (case_id, step_id, occurrence) exists
state  = done → hidden · due_on < today → overdue · = today → due · ≤ today + 7 → upcoming
blocked_reason = 'product_unverified' when every product of the step is unverified
                 'awaiting_approval'  when approval_required (until Q1 is decided)
```

Open-ended repeats are generated only up to `today + 7` (`generate_series`). Built in T-025; `blocked_reason` also has
`no_product` (an apply step whose plan lists no usable product). Retired products are left out. The view also
returns the tree's size class and, per allowed product, the dose for that size — so the to-do
can say "R046 · 2 L of mix".

## Workflow

| Step | Who | How |
|---|---|---|
| 1. Report a problem | worker | scan QR → "Report a problem" → `problem_report_v1` (problem, severity, photo). RPC opens the case with the problem's active plan; tier-2 alert, tier-1 if severity ≥ 3. |
| 2. Plan runs | — | to-dos appear on the tree page, the worker's today list and the manager's list. |
| 3. Do the work | worker | tap a to-do → form pre-filled with case/step/occurrence; pick the product actually used and the amount; photo if the step needs one. |
| 4. Propose closing | worker | an inspection with `propose_close` → case `closure_proposed`. |
| 5. Close / continue | manager | resolve, keep treating (back to `open`), or cancel. A relapse opens a new case with `reopens_case_id`. |

Severe cases suppress normal fertiliser steps (master rule S01) — applies once stage plans exist
(T-059).

## Loading the farm's data

Like trees (`data/trees_zone_a.csv`, `trees:sync`): the farm's sheets are exported to CSV, normalised by a script
into `data/`, and synced into the DB with a dry run by default.

| File | Made by | Synced by |
|---|---|---|
| `data/products.csv` | `scripts/normalize-product-sheet.ts` (register + TH tab 4) | `npm run products:sync` |
| `data/problems.csv`, `data/plan_steps.csv` | `scripts/normalize-plan-sheet.ts` (TH tabs 2–3) | `npm run plans:sync` — a changed plan becomes a new version |
| initial cases | `data/trees_zone_a.csv` columns `problem` (39 trees: 21 root rot, 10 stunted, 5 borer, …) | `npm run cases:seed-from-survey` (dry run first) |

## SOP review — fungal-disease SOP (2026-12-05)

The farm shared a written SOP, "SOP การตรวจสอบและติดตามการรักษาโรคเชื้อราต้นทุเรียนผ่าน App"
(GPT-drafted, like the master), plus the owner's notes: *scan QR → report to the crew lead →
find the treatment → photo & report*, a clear split between **crew lead** and **worker** jobs,
and per-disease **reference photos and treatments**, so a dashboard can show whether workers
treated as prescribed and whether each tree got better or worse week by week.

### Already covered by this design

| SOP | Here |
|---|---|
| Tree-centred: scan QR → open a case | `problem_report_v1` opens a case (like bloom → set) |
| Disease master | `problem_types` |
| Chemical master (FRAC, PHI, REI, re-use interval) | `products` (024); unverified products can't be prescribed |
| 28-day follow-up (days 0, 3–4, 7, 14, 21, 28) | `inspect` plan steps with `offset_day` |
| Workers can't change product or rate | product picker limited to the step's products; RPC refuses others |
| Work done ≠ cured; manager closes | workers only propose closure; managers resolve (S08) |
| OVERDUE is an alert, not a status | `care_todos.state`, derived |
| Relapse | new case with `reopens_case_id` |
| Alert when worse (§13) / severe case | `case_worsening` (tier 1), `case_opened` tier 1 at severity ≥ 3 |
| Audit log | append-only `task_logs` + `amended_by` |
| Many SOP statuses (ASSIGNED, IN PROGRESS, WORK COMPLETED, MONITORING) | derived from to-dos, not stored |

### Gaps found

1. **Crew lead role (หัวหน้าคนงาน).** Only `worker`/`manager`/`owner` exist. SOP §14 and the
   owner want a lead who assigns work, runs follow-up inspections and *proposes* diagnoses and
   plan changes, scoped to their zones. Option: a `lead` role (touches `lib/auth/gate.ts`, RLS,
   route guards) vs a flag on `workers`. Farm/dev decision.
2. **Reference photos per problem type.** `problem_types` has only `symptoms_th`. Add a
   `problem_type_photos` table (Storage) shown in the problem picker so workers compare before
   choosing. Treatments per problem are already the problem's active plan.
3. **Several photos per log.** `task_logs.photo_url` holds one photo. The SOP requires whole
   tree + affected area + trunk base on a report, and before/after photos on a treatment. Needs a
   `task_log_photos` table (log, slot, url). Also feeds the manager's side-by-side before/after
   comparison (§10: pick two dates, show date, photographer, severity, lesion size).
4. **Multi-select field type.** "Where found" (leaf, branch, trunk, trunk base, roots — the SOP's
   5 inspection areas) and "symptoms seen" need a `multi_select` field: renderer case, widget,
   `lib/validation/fields.ts` case. Symptoms can be options in the form's `fields` JSON; a
   `symptoms` table only if the farm wants symptom → disease analytics.
5. **Richer `case_inspection_v1`.** Today it has only severity and `propose_close`. Add: better / same /
   worse / unknown for new lesions, existing lesion size, leaf drop, branch dieback, canopy,
   roots & trunk base; lesion width × length (cm); number of new lesions and affected branches;
   the inspector's conclusion (continue / adjust plan / move to recovery / propose closing).
   This is what makes the **weekly better/worse trend** possible on the dashboard.
6. **Responsible worker & "treated as prescribed".** To-dos are per zone, with no assignee. Add a
   responsible worker per case (resolves T-039) and measure in SQL: on time (log date vs
   `due_on`), right product (already enforced), right amount (`product_amount` vs the size-class
   dose — flag beyond a tolerance, e.g. `dose_deviation`).
7. **Unknown problem & pending review.** The SOP's FG99 "unknown — awaiting manager", and the
   owner's "report to the lead first", mean a report may not name a known problem and the plan
   should wait for diagnosis. Add case status `pending_review`: the case opens immediately, a
   manager confirms problem + severity, then the plan's anchor starts. Fits Q1 (T-042).

Smaller:
- **Closing checklist (§17):** resolve requires the 8 checks and a manager scan of the tree's QR
  the same day — managers have no scan flow yet.
- **Severity-driven inspection frequency:** level 3–4 inspected more often than the plan's
  default (TH tab 1: level 2 ≤ 3 d, level 3 daily). `care_todos` doesn't do this yet.
- **Treatment cost per tree (§16):** needs a unit price on `products` (or with stock, T-058).
- **Notifications (§13):** the app has alerts and to-do lists, no push or morning messages.
- **Statuses to store** beyond the current four: `pending_review`, `tree_lost` (tree dead or
  removed). `RECOVERY` could be a recovery plan or a derived phase — decide with the farm.
- **Dashboard (§12):** trees with problems, by status, by problem, severe still open, today's
  treatments / inspections, overdue, awaiting closure, filterable by zone, problem, severity and
  responsible worker. Counts aggregated in SQL. KPIs (§16): on-time treatment and inspection
  ≥ 95 %, before/after photos on every case, relapse within 30 days, cost per tree, tree loss.

### Reconciling the disease list

The SOP's codes FG01–FG08 are all fungal (anthracnose, leaf blight, algal leaf spot, pink
disease, Phytophthora branch rot, root rot, collar rot, stem rot; FG99 unknown). The farm's
survey problems are mostly root rot (21), stunting (10) and stem borer (5), and the SOP itself
says the system must not be fungal-only. Recommendation: one list — keep T01–T08 and split T03
(leaf & branch disease) into the specific fungal diseases, since each has its own plan. Note
`problem_types.problem_code` is CHECKed `^[A-Z][0-9]{2}$`, so `FG01`-style codes would need
that constraint changed.

The SOP's images (from Vietnamese sites), dashboard numbers and severity percentages
(≤ 10 / 11–25 / 26–50 / > 50 % of canopy) are illustrative; disease-specific treatments still
need a plant-pathology check before use.

## Open questions (farm — tracked as T-04x)

- **SOP suggests answers to Q1 and Q4** (owner to confirm): treatment waits for manager
  approval; the worker sets a preliminary severity and the manager confirms it.
- **Q5 Crew lead:** a new role or a flag on worker accounts? What exactly may a lead do?
- **Q6 Disease list:** adopt T01–T08 with T03 split into fungal diseases, or the SOP's FG codes?

- **Q1 Approval.** TH workbook: a plan starts *immediately* when a worker reports a problem.
  Master workflow: a manager approves each task first (`approval_required = 1` on every row).
  The design supports both: the case always opens immediately; `approval_required` steps show as
  "awaiting approval" until a manager approves. Farm to choose (T-042).
- **Q2** Tree size classes by age (T-043). **Q3** Products that must not be mixed, or need a gap
  (T-044). **Q4** Who sets severity — worker or manager (T-046).
- The master's other plans — new trees (52 weeks), flowering, fruiting, post-harvest, daily /
  weekly routines — aren't in the TH sign-off yet (T-045). Routines are zone-level, not per tree,
  and get their own design (T-057).
- `assignments` (`005`) is unused; derived to-dos don't need it. Decide in T-039.
