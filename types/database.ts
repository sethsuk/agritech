// Hand-written types matching our SQL schema.
// Run `supabase gen types typescript` to regenerate automatically after schema changes.

import type { Side } from "@/lib/treeId";

/** UI names: worker, supervisor (`manager`), admin, owner. Admins and owners see the whole
 *  farm; a supervisor only their `zone_sides` (039). */
export type UserRole = "worker" | "manager" | "admin" | "owner";
export type TreeStatus = "active" | "retired" | "dead";
/** Why a set closed. All but "failed" are derived by sync_set() (014_functions.sql). */
export type SetCloseReason = "harvested_out" | "final_pick" | "all_dropped" | "failed" | "bloom_voided";
/** Lifecycle stage, derived by the set_state view — never stored. */
export type SetStage = "flowering" | "developing" | "harvesting" | "closed";
export type GenerationColor = "red" | "blue" | "yellow" | "white";
export type WorkerTrustTier = "trusted" | "standard" | "audit";
export type WorkerLanguage = "my" | "th" | "en";
export type PhotoPolicyMode = "always" | "audit_only" | "never";
export type PhotoRequirementReason = "task_default" | "random_audit" | "alert_followup" | "none";
export type AssignmentStatus = "pending" | "in_progress" | "completed" | "overdue" | "skipped";
export type AssignmentPriority = "low" | "normal" | "high" | "urgent";
export type AssignmentSource = "recurring" | "alert_triggered" | "manual";
export type AlertTier = "tier_1" | "tier_2" | "tier_3";
export type AlertCategory = "farm_health" | "fraud_signal" | "inactivity" | "compliance";
export type AlertStatus = "open" | "reviewed" | "resolved" | "dismissed";
export type ValidationStatus = "passed" | "flagged" | "rejected";
export type Severity = "none" | "mild" | "moderate" | "severe";
export type CorrectionType = "correction" | "void";

export interface I18nString {
  th: string;
  my: string;
  en: string;
  icon?: string;
}

export interface TaskFieldOption {
  value: string;
  icon: string;
  label: I18nString;
  /** problem_picker: the option's problem group (the picker shows groups first). */
  group?: ProblemGroup;
  /** product_picker: the bottle/bag photo (lib/productPhotos.ts), if there is one. */
  image?: string;
  /** product_picker: what the bottle/bag looks like on the shelf ("blue-label bottle"). */
  hint?: I18nString;
  /** product_picker: the zone-spray kinds the product is listed under (products.spray_kinds). */
  kinds?: string[];
  /** worker_multi_picker: the person's supervisor (their team), and whether they're active. */
  supervisor?: string | null;
  inactive?: boolean;
}

export type TaskFieldType =
  | "numeric_counter"
  | "slider"
  | "dropdown"
  | "color_picker"
  | "severity_picker"
  | "grade_counter"
  /** Picks one of the tree's open sets; value is the set_id (harvest, fruit check). */
  | "set_picker"
  /** Yes/no; value is a boolean. */
  | "toggle"
  /**
   * One problem type. Its options are NOT stored in the definition: the server fills them
   * in from problem_types when it loads the definition (lib/server/taskDefs.ts).
   */
  | "problem_picker"
  /** Products used (string[]; old logs hold one string), plus "none" / "other". Options filled in from products, like problem_picker. */
  | "product_picker"
  /** Any number of the declared options; value is a string[]. */
  | "multi_choice"
  /** One uploaded photo; value is its URL (must be in the logging worker's own folder). */
  | "photo"
  /** Free text, ≤ 1000 characters. */
  | "text"
  /**
   * Everyone who did the work (042): a list of worker ids. Options (every field-work person)
   * are filled in by the server like problem_picker; the form lists the recorder's team first.
   */
  | "worker_multi_picker";

/** task_definitions.task_type values the code branches on. */
export type TaskType =
  | "fertilizer"
  | "watering"
  | "bloom_log"
  | "pest_inspection"
  | "soil_check"
  | "fruit_check"
  | "harvest"
  | "problem_report"
  | "problem_treat"
  | "problem_check"
  /** 041: ribbons tied after the last thinning, one group (set) per colour. */
  | "ribbon_tag"
  /** 041: "I did this" for a growth stage (task_logs.stage_id, + set_id for a group stage). */
  | "stage_check";

export interface TaskField {
  field_id: string;
  type: TaskFieldType;
  label_icon: string;
  label: I18nString;
  required: boolean;
  min?: number;
  max?: number;
  default_value?: number;
  warn_below?: number;
  warn_above?: number;
  step?: number;
  options?: TaskFieldOption[];
  /** Optional helper text shown under the field. */
  hint?: I18nString;
  /**
   * A required field stops being required while this (toggle) field is true — e.g. the
   * harvest's grade counts aren't needed for a "last pick" that found no fruit.
   */
  required_unless?: string;
  /** photo: how many photos the field takes (default 1). Above 1 the value is a string[]. */
  max_photos?: number;
}

// DB row shapes

export interface DbUser {
  id: string;
  role: UserRole;
  display_name: string;
  /** English spelling of the name (013); shown in brackets after display_name. */
  display_name_en: string | null;
  /** FALSE = a staff account kept out of field work: no workers row, so it's in no worker
   *  list or assign picker (027 skips it). */
  field_work: boolean;
  /** A supervisor's zone sides (zoneKey: "AL", "D", …; 039). Only read for role `manager`. */
  zone_sides: string[] | null;
  created_at: string;
  updated_at: string;
}

export interface DbWorker {
  worker_id: string;
  language: WorkerLanguage;
  assigned_zones: string[];
  active: boolean;
  /** The worker's team: their supervisor's user id (039). */
  supervisor_id: string | null;
  trust_tier: WorkerTrustTier;
  trust_tier_set_by: string;
  trust_tier_changed_at: string;
  created_at: string;
  updated_at: string;
}

export interface DbWorkerWithUser extends DbWorker {
  users: DbUser;
}

export interface DbTree {
  tree_id: string;
  qr_code: string;
  /** NUMERIC columns arrive from PostgREST as strings — parse with Number(). */
  lat: number | string;
  long: number | string;
  /** When lat/long were captured on site; null = placeholder, GPS check skipped (019). */
  location_set_at: string | null;
  /** ± metres of the fix the location was captured with (022); null = unknown. */
  location_accuracy_m: number | string | null;
  zone: string;
  side: Side;
  row_num: number;
  position: number;
  /** NULL when nobody has recorded it (new zones arrive from the survey without ages). */
  planted_date: string | null;
  variety: string;
  status: TreeStatus;
  retired_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbTaskDefinition {
  task_def_id: string;
  task_type: string;
  display_name_th: string;
  display_name_my: string;
  display_name_en: string;
  icon: string | null;
  photo_policy_mode: PhotoPolicyMode;
  requires_qr_scan: boolean;
  min_completion_seconds: number;
  min_qr_to_submit_seconds: number;
  fields: TaskField[];
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbTaskLog {
  log_id: string;
  tree_id: string;
  task_def_id: string;
  task_type: string;
  assignment_id: string | null;
  worker_id: string;
  submitted_at: string;
  form_opened_at: string;
  qr_scanned_at: string;
  qr_value: string;
  gps_lat: number | null;
  gps_long: number | null;
  gps_delta_meters: number | null;
  gps_accuracy_m: number | null;
  form_data: Record<string, unknown>;
  photo_required: boolean;
  photo_requirement_reason: PhotoRequirementReason;
  photo_audit_selection_seed: string | null;
  photo_url: string | null;
  validation_status: ValidationStatus;
  validation_flags: string[];
  notes_text: string | null;
  created_at: string;
  // NULL on an original submission. Set on a row that amends an earlier one — see
  // 012_task_log_corrections.sql. correction_of_log_id always points at the root
  // log, never at another correction/void.
  correction_of_log_id: string | null;
  correction_type: CorrectionType | null;
  correction_reason: string | null;
  /** Who made a correction/void (the worker, or a manager); null on submissions. */
  amended_by: string | null;
  /** The set a fruit check / harvest was logged against (bloom logs: NULL — see sets.bloom_log_id). */
  set_id: string | null;
  /** The problem case a report / treatment / check belongs to (024); root rows only. */
  case_id: string | null;
  /** The plan step a treatment / check was logged for; NULL = an extra one. */
  step_id: string | null;
  /** The care plan and its step a care_* log belongs to (030); root rows only. */
  plan_id: string | null;
  plan_step_id: string | null;
  /** The growth stage a stage_check log records (041); root rows only. */
  stage_id: string | null;
}

export interface DbSet {
  set_id: string;
  tree_id: string;
  color: GenerationColor;
  bloom_log_id: string;
  bloom_date: string;
  estimated_maturation_days: number;
  harvest_window_start: string;
  harvest_window_end: string;
  closed_at: string | null;
  close_reason: SetCloseReason | null;
  /** The season's first-bloom log this ribbon group belongs to (041); NULL on older sets. */
  season_log_id?: string | null;
  created_at: string;
  updated_at: string;
}

// --- Problems (024_problems.sql) ---

export type ProblemGroup = "disease" | "pest" | "soil_nutrient" | "other";
/** sync_case() derives open / ready_to_close / voided; a manager closes. */
export type CaseStatus = "open" | "ready_to_close" | "closed" | "voided";
export type StepKind = "treat" | "check";

export interface DbProduct {
  product_id: string;
  name_th: string;
  name_my: string;
  name_en: string;
  form: "liquid" | "powder" | "granule";
  label_rate_th: string | null;
  label_rate_en: string | null;
  sort_order: number;
  active: boolean;
  product_group: "fertiliser" | "insecticide" | "fungicide" | "root_rot" | "other" | null;
  package_th: string | null;
  package_my: string | null;
  package_en: string | null;
  spray_kinds: string[];
}

export interface DbProblemType {
  problem_type_id: string;
  problem_group: ProblemGroup;
  name_th: string;
  name_my: string;
  name_en: string;
  symptoms_th: string | null;
  symptoms_my: string | null;
  symptoms_en: string | null;
  close_criteria_th: string | null;
  close_criteria_my: string | null;
  close_criteria_en: string | null;
  icon: string;
  sort_order: number;
  active: boolean;
}

export interface DbProblemCase {
  case_id: string;
  tree_id: string;
  problem_type_id: string;
  report_log_id: string | null;
  opened_at: string;
  plan_started_at: string;
  status: CaseStatus;
  closed_at: string | null;
  closed_by: string | null;
  close_photo_url: string | null;
  close_note: string | null;
  created_at: string;
}

export interface DbProblemStep {
  step_id: string;
  problem_type_id: string;
  kind: StepKind;
  day_offset: number;
  action_th: string;
  action_my: string;
  action_en: string;
  suggested_products: string[];
  confirmed: boolean;
  active: boolean;
  /** 040: hands-on step — the treat form hides its product picker. */
  no_product: boolean;
  /** T-107: days allowed after day_offset before the step is overdue (3 on a first treatment). */
  grace_days: number;
}

/** A plan step as the sorting page previews it (no `active`: only active steps are sent). */
export type ProblemPlanStep = Omit<DbProblemStep, "active" | "grace_days">;

/** problem_case_state — a case plus its derived severity, last outcome and counts. */
export interface ProblemCaseState extends DbProblemCase {
  zone: string;
  side: Side;
  problem_group: ProblemGroup;
  name_th: string;
  name_my: string;
  name_en: string;
  icon: string;
  /** 1 mild … 4 critical; the latest of report, checks and a manager's override. */
  severity: number | null;
  last_outcome: "better" | "same" | "worse" | null;
  last_check_at: string | null;
  treat_count: number;
  check_count: number;
  last_activity_at: string | null;
  reported_by: string | null;
  reported_by_name: string | null;
}

/**
 * case_todos — one plan step of an open case, with its due date and whether it's done; plus
 * one rolling severity follow-up check per case at severity 2+ (every 3 days / daily).
 */
export interface CaseTodo {
  todo_key: string;
  case_id: string;
  tree_id: string;
  zone: string;
  side: Side;
  problem_type_id: string;
  /** NULL on the rolling severity follow-up (not a plan step; logged as an extra check). */
  step_id: string | null;
  kind: StepKind;
  day_offset: number | null;
  action_th: string;
  action_my: string;
  action_en: string;
  suggested_products: string[];
  confirmed: boolean;
  due_date: string;
  done_log_id: string | null;
  done: boolean;
  overdue: boolean;
  /** To do now and not overdue — for a first treatment, from day 0 to its due date (T-107). */
  due_today: boolean;
  /** A hands-on treat step (040 `problem_steps.no_product`) — not in the view; the APIs add it
   *  (`withNoProduct`, lib/server/stepProducts.ts) so screens can say "no medicine this step". */
  no_product?: boolean;
}

/** zone_sprays (031) — one spray for a row range of a zone side, logged without scanning. */
export interface DbZoneSpray {
  spray_id: string;
  zone: string;
  side: Side;
  row_from: number;
  row_to: number;
  /** The whole zone side (row_from..row_to = its first..last row). */
  whole_zone: boolean;
  /** The first of spray_kinds (kept for code before 032); null before kinds existed. */
  spray_kind: string | null;
  /** The farm's spray kinds (lib/zoneSprayKinds.ts), in the farm's order — several can be
   *  mixed in one tank (032). Empty before kinds existed. Read through sprayKindsOf(). */
  spray_kinds: string[];
  problem_type_id: string | null;
  products: string[];
  amount: number | null;
  unit: string | null;
  photo_urls: string[];
  note: string | null;
  worker_id: string;
  sprayed_at: string;
  submission_id: string | null;
  voided_at: string | null;
  voided_by: string | null;
  created_at: string;
}

/** care_plans (030) — a fixed schedule of work for one tree from a Day 0 (post-harvest). */
export interface DbCarePlan {
  plan_id: string;
  tree_id: string;
  plan_type_id: string;
  day0: string; // Bangkok date
  started_from: "harvest" | "manager";
  start_log_id: string | null;
  started_by: string | null;
  status: "open" | "closed";
  outcome: "approved" | "cancelled" | "superseded" | null;
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
}

/** care_plan_state (030) — a plan with its derived day, health group and progress. */
export interface CarePlanState extends DbCarePlan {
  zone: string;
  side: Side;
  name_th: string;
  name_my: string;
  name_en: string;
  icon: string;
  length_days: number;
  day_n: number;
  health_group: "A" | "B" | "C" | "D" | null;
  last_decision: "approved" | "not_ready" | null;
  last_decision_at: string | null;
  steps_total: number;
  steps_done: number;
  overdue_count: number;
  /** Steps waiting for a supervisor to confirm a worker's "gone" (PH-08). */
  awaiting_count: number;
}

/** care_todos (030) — one step of an open plan, with its window. */
export interface CareTodo {
  todo_key: string;
  plan_id: string;
  tree_id: string;
  zone: string;
  side: Side;
  plan_type_id: string;
  step_id: string;
  task_def_id: string;
  start_day: number;
  end_day: number;
  title_th: string; title_my: string; title_en: string;
  detail_th: string; detail_my: string; detail_en: string;
  note_th: string | null; note_my: string | null; note_en: string | null;
  staff_only: boolean;
  sort_order: number;
  start_date: string;
  end_date: string;
  done_log_id: string | null;
  done: boolean;
  visible: boolean;
  overdue: boolean;
  /** A repeating step (PH-08): re-check this many days after a "still found" log; else null. */
  repeat_days: number | null;
  /** How many logs the step has had — > 0 on a repeating step means this is a re-check. */
  repeat_round: number;
  last_log_at: string | null;
  /** A worker said "gone" on a repeating step; a supervisor must confirm or reject. */
  awaiting_confirmation: boolean;
  last_log_id: string | null;
}

/** /api/worker/today: a tree's care-plan work (030) — its most urgent open step, and how many more. */
export interface TodayPlanTree {
  tree_id: string;
  zone: string;
  top: CareTodo;
  more: number;
  overdue: boolean;
  ownZone: boolean;
}

/** problem_case_list (025) — a case for the managers' list, with its to-do summary. */
export interface ProblemCaseListRow extends ProblemCaseState {
  overdue_count: number;
  oldest_overdue: string | null;
  next_due: string | null;
  /** Last day for work that can be done today already; null when nothing is due yet. */
  due_now: string | null;
  /** Live reports on the case (035: other workers' reports are added to it); from the API. */
  report_count?: number;
}

/** problem_case_reporters (035) — who has reported a case: the first report and added ones. */
export interface ProblemCaseReporters {
  case_id: string;
  report_count: number;
  reporter_ids: string[];
}

/** A manager's action on a case (problem_case_actions). */
export interface DbProblemCaseAction {
  action_id: string;
  case_id: string;
  /** open: a manager opened the case without a worker's report (026). */
  action: "open" | "set_severity" | "set_problem_type" | "extend" | "close" | "reopen";
  actor: string;
  at: string;
  severity: number | null;
  problem_type_id: string | null;
  photo_url: string | null;
  note: string | null;
}

/** problem_case_logs — a case's live logs (effective_task_logs + case_id / step_id). */
export interface ProblemCaseLog extends EffectiveTaskLog {
  case_id: string;
  step_id: string | null;
}

/** worker_problem_timeliness (025) — plan steps done on time / late, last 90 days. */
export interface WorkerProblemTimeliness {
  worker_id: string;
  on_time: number;
  late: number;
  assigned_overdue: number;
}

/** zone_todos — today's watering for one zone side. */
export interface ZoneTodo {
  todo_key: string;
  zone: string;
  side: Side;
  routine: "watering";
  day: string;
  trees: number;
  done: boolean;
  done_by: string | null;
  done_by_name: string | null;
  duration_minutes: number | null;
  done_at: string | null;
  reduce_water_trees: string[];
}

// --- Views (013_views.sql) — derived on read, never stored ---

/** One row per live record: latest correction applied, voided records removed. */
export interface EffectiveTaskLog {
  log_id: string;
  tree_id: string;
  zone: string;
  side: Side;
  task_def_id: string;
  task_type: string;
  set_id: string | null;
  worker_id: string;
  worker_name: string | null;
  submitted_at: string;
  form_opened_at: string;
  qr_scanned_at: string;
  qr_value: string;
  gps_lat: number | string | null;
  gps_long: number | string | null;
  gps_delta_meters: number | string | null;
  form_data: Record<string, unknown>;
  validation_status: ValidationStatus;
  validation_flags: string[];
  photo_required: boolean;
  photo_url: string | null;
  notes_text: string | null;
  latest_correction_id: string | null;
  corrected_at: string | null;
}

export interface SetState extends DbSet {
  bloom_flowers: number | null;
  latest_fruit_count: number | null;
  last_checked_at: string | null;
  harvested_total: number;
  harvested_since_check: number;
  harvest_count: number;
  final_pick: boolean;
  last_harvest_at: string | null;
  remaining: number;
  lost: number | null;
  stage: SetStage;
}

/** One stage of the bloom → harvest guide (041, seed 06). Day ranges are hints only. */
export interface GrowthStage {
  stage_id: string;
  sort: number;
  /** "tree" = the whole tree, before ribbons; "group" = one ribbon colour. */
  level: "tree" | "group";
  day_from: number;
  day_to: number;
  icon: string;
  name_th: string; name_my: string; name_en: string;
  looks_th: string; looks_my: string; looks_en: string;
  todo_th: string; todo_my: string; todo_en: string;
  caution_th: string | null; caution_my: string | null; caution_en: string | null;
  suggested_products: string[];
  no_product: boolean;
  /** The form that records this stage, instead of "I did this" (bloom, ribbons, harvest). */
  records_with: string | null;
  /** A supervisor decides this stage (approve harvest / not yet). */
  staff_approval: boolean;
  /** Farm-confirmed; false shows a "draft" badge. */
  confirmed: boolean;
  active: boolean;
}

/** A tree's open season (041): its latest first-bloom record, until its groups are all picked. */
export interface OpenSeason {
  tree_id: string;
  season_log_id: string;
  bloom_at: string;
  bloom_date: string;
  day_n: number;
  has_groups: boolean;
}

/** One thing to look at (041 growth_targets): a tree before ribbons (set_id null) or a group. */
export interface GrowthTarget {
  tree_id: string;
  set_id: string | null;
  color: GenerationColor | null;
  season_log_id: string;
  bloom_date: string;
  level: "tree" | "group";
  day_n: number;
  last_stage_id: string | null;
  last_at: string | null;
  effective_day: number;
  expected_stage_id: string | null;
  nudge: boolean;
}

export interface GrowthStageEvent {
  tree_id: string;
  set_id: string | null;
  stage_id: string;
  at: string;
  log_id: string | null;
  worker_name: string | null;
}

/** /today's "go and check" rows (growth_nudges). */
export interface GrowthNudgeTree {
  tree_id: string;
  zone: string;
  ownZone: boolean;
  items: { set_id: string | null; color: GenerationColor | null; expected_stage_id: string; last_stage_id: string | null; day_n: number }[];
}

/** A worker's problem report waiting for a supervisor to sort it (042 problem_report_inbox). */
export interface ProblemReportInboxRow {
  log_id: string;
  tree_id: string;
  zone: string;
  side: string;
  worker_id: string;
  worker_name: string | null;
  submitted_at: string;
  form_data: Record<string, unknown>;
  severity: number | null;
}

/** One zone side's problem progress (042 zone_problem_progress) — the owner's Staff page. */
export interface ZoneProblemProgress {
  zone: string;
  side: string;
  live: number;
  new_reports: number;
  overdue_visits: number;
  on_time_30d: number;
  late_30d: number;
  closed_30d: number;
}

/** Bloom page rows (042 bloom_progress): one per zone side. */
export interface BloomProgressSide {
  zone: string;
  side: string;
  trees: number;
  noSeason: number;
  harvestFrom: string | null;
  harvestTo: string | null;
  stages: { stage_id: string; trees: number; groups: number; items: { tree_id: string; color: GenerationColor | null; set_id: string | null }[] }[];
}

export interface WorkerStats {
  worker_id: string;
  logs_total: number;
  logs_flagged: number;
  avg_completion_seconds: number;
  recent_logs_total: number;
  recent_logs_flagged: number;
  recent_avg_completion_seconds: number;
  last_log_at: string | null;
}

export interface TreeSummary {
  tree_id: string;
  zone: string;
  side: Side;
  status: TreeStatus;
  last_log_at: string | null;
  open_alerts: number;
  has_tier1_alert: boolean;
  open_sets: number;
}

export interface DbAlert {
  alert_id: string;
  tier: AlertTier;
  category: AlertCategory;
  subtype: string;
  tree_id: string | null;
  worker_id: string | null;
  triggered_by_log_id: string | null;
  status: AlertStatus;
  resolution_action_taken: string | null;
  resolution_resolved_by: string | null;
  resolution_resolved_at: string | null;
  resolution_notes: string | null;
  suggested_response_task_def_id: string | null;
  created_at: string;
}

export interface DbAssignment {
  assignment_id: string;
  worker_id: string;
  tree_id: string;
  task_def_id: string;
  scheduled_for: string;
  priority: AssignmentPriority;
  source: AssignmentSource;
  triggered_by_alert_id: string | null;
  status: AssignmentStatus;
  completed_log_id: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Write RPCs return either a success payload or `{ error: <code>, ...details }` — never
 * raise — so API routes can map the code to a translated message.
 */
export type RpcResult = { error?: string; [key: string]: unknown };

// Supabase client generic, hand-built from the Row interfaces above rather than
// `supabase gen types typescript` (that needs Docker running locally — see the
// comment at the top of this file). Insert/Update are intentionally loose
// (Partial<Row>) rather than precisely matching DB defaults/nullability; regenerate
// this properly with the Supabase CLI once Docker is available.
//
// Flatten forces `interface` types into plain object types — without it, postgrest-js's
// conditional query-result types fail to pattern-match against named interfaces and
// silently resolve every query result to `never`.
type Flatten<T> = { [K in keyof T]: T[K] };
type Table<Row> = {
  Row: Flatten<Row>;
  Insert: Flatten<Partial<Row>>;
  Update: Flatten<Partial<Row>>;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      users: Table<DbUser>;
      workers: Table<DbWorker>;
      trees: Table<DbTree>;
      task_definitions: Table<DbTaskDefinition>;
      task_logs: Table<DbTaskLog>;
      sets: Table<DbSet>;
      alerts: Table<DbAlert>;
      assignments: Table<DbAssignment>;
      products: Table<DbProduct>;
      problem_types: Table<DbProblemType>;
      problem_steps: Table<DbProblemStep>;
      problem_cases: Table<DbProblemCase>;
      problem_case_actions: Table<DbProblemCaseAction>;
      zone_routine_logs: Table<{
        routine_log_id: string; zone: string; side: string; routine: "watering"; day: string;
        worker_id: string; duration_minutes: number | null; note: string | null; created_at: string;
      }>;
      todo_assignments: Table<{ todo_key: string; worker_id: string; assigned_by: string; assigned_at: string }>;
      problem_case_assignments: Table<{ case_id: string; worker_id: string; assigned_by: string; assigned_at: string }>;
      care_plan_types: Table<{ plan_type_id: string; name_th: string; name_my: string; name_en: string; icon: string; length_days: number; active: boolean }>;
      care_plan_steps: Table<Omit<CareTodo, "todo_key" | "plan_id" | "tree_id" | "zone" | "side" | "start_date" | "end_date" | "done_log_id" | "done" | "visible" | "overdue"> & { active: boolean; no_product: boolean }>;
      care_plans: Table<DbCarePlan>;
      zone_sprays: Table<DbZoneSpray>;
      growth_stages: Table<GrowthStage>;
      set_actions: Table<{ action_id: string; set_id: string; action: "approve_harvest" | "not_yet"; actor: string; note: string | null; created_at: string }>;
      problem_report_reviews: Table<{ report_log_id: string; outcome: "cases" | "no_problem"; actor: string; at: string; note: string | null }>;
      problem_case_reports: Table<{ case_id: string; report_log_id: string }>;
    };
    Views: {
      effective_task_logs: { Row: Flatten<EffectiveTaskLog>; Relationships: [] };
      set_state: { Row: Flatten<SetState>; Relationships: [] };
      worker_stats: { Row: Flatten<WorkerStats>; Relationships: [] };
      tree_summary: { Row: Flatten<TreeSummary>; Relationships: [] };
      problem_case_state: { Row: Flatten<ProblemCaseState>; Relationships: [] };
      case_todos: { Row: Flatten<CaseTodo>; Relationships: [] };
      zone_todos: { Row: Flatten<ZoneTodo>; Relationships: [] };
      problem_case_list: { Row: Flatten<ProblemCaseListRow>; Relationships: [] };
      problem_case_logs: { Row: Flatten<ProblemCaseLog>; Relationships: [] };
      problem_case_reporters: { Row: Flatten<ProblemCaseReporters>; Relationships: [] };
      worker_problem_load: { Row: { worker_id: string; assigned_live: number; overdue_cases: number }; Relationships: [] };
      worker_problem_timeliness: { Row: Flatten<WorkerProblemTimeliness>; Relationships: [] };
      care_plan_state: { Row: Flatten<CarePlanState>; Relationships: [] };
      care_todos: { Row: Flatten<CareTodo>; Relationships: [] };
      care_plan_logs: { Row: Flatten<EffectiveTaskLog & { plan_id: string; plan_step_id: string }>; Relationships: [] };
      open_seasons: { Row: Flatten<OpenSeason>; Relationships: [] };
      growth_targets: { Row: Flatten<GrowthTarget>; Relationships: [] };
      growth_stage_events: { Row: Flatten<GrowthStageEvent>; Relationships: [] };
      problem_report_inbox: { Row: Flatten<ProblemReportInboxRow>; Relationships: [] };
      zone_problem_progress: { Row: Flatten<ZoneProblemProgress>; Relationships: [] };
      worker_jobs: { Row: { worker_id: string; jobs_total: number; jobs_30d: number; jobs_90d: number }; Relationships: [] };
    };
    Functions: {
      submit_task_log: { Args: { p: Record<string, unknown> }; Returns: RpcResult };
      /** 029 → 042: a plain pass-through kept for old clients (reports no longer name problems). */
      submit_problem_report: { Args: { p: Record<string, unknown> }; Returns: RpcResult };
      /** 042: a supervisor sorts a report into problems (empty list = no problem found). */
      sort_problem_report: { Args: { p_report: string; p_actor: string; p_problems: { problem_type: string; severity: number }[]; p_note?: string | null; p_at?: string | null }; Returns: RpcResult };
      bloom_progress: { Args: { p_sides: string[] | null }; Returns: BloomProgressSide[] };
      /** 044: the dashboard's "trees to check", per zone side. */
      growth_check_counts: { Args: { p_sides: string[] | null }; Returns: { zone: string; side: string; trees: number }[] };
      /** 041: ribbons — one log + group per colour, one transaction. */
      submit_ribbon_tags: { Args: { p: Record<string, unknown> }; Returns: RpcResult };
      /** 045: one form for all of a tree's due treatments — one treat log per problem, all or nothing. */
      submit_tree_treatments: { Args: { p: Record<string, unknown> }; Returns: RpcResult };
      manager_set_action: { Args: { p_set: string; p_actor: string; p_action: string; p_note?: string | null }; Returns: RpcResult };
      growth_nudges: { Args: { p_zones: string[] | null; p_limit: number }; Returns: { total: number; rows: GrowthNudgeTree[] } };
      correct_task_log: {
        Args: {
          p_log_id: string; p_actor: string; p_staff: boolean; p_form: Record<string, unknown>;
          p_flags: string[]; p_reason: string;
        };
        Returns: RpcResult;
      };
      void_task_log: { Args: { p_log_id: string; p_actor: string; p_staff: boolean; p_reason: string }; Returns: RpcResult };
      dashboard_snapshot: { Args: { p_stale_days?: number; p_sides?: string[] | null }; Returns: unknown };
      manager_set_failed: { Args: { p_set: string; p_failed: boolean }; Returns: RpcResult };
      manager_start_care_plan: {
        Args: {
          p_actor: string; p_type: string; p_day0: string; p_tree?: string | null; p_zone?: string | null;
          p_side?: string | null; p_replace?: boolean;
        };
        Returns: RpcResult;
      };
      manager_cancel_care_plan: { Args: { p_plan: string; p_actor: string }; Returns: RpcResult };
      log_zone_spray: { Args: { p: Record<string, unknown> }; Returns: RpcResult };
      void_zone_spray: { Args: { p_spray: string; p_actor: string; p_staff: boolean; p_reason: string }; Returns: RpcResult };
      today_plan_trees: { Args: { p_staff: boolean; p_zones: string[]; p_limit: number }; Returns: RpcResult };
      manager_care_step_action: {
        Args: { p_plan: string; p_step: string; p_actor: string; p_action: string; p_note?: string | null };
        Returns: RpcResult;
      };
      manager_case_action: {
        Args: {
          p_case: string; p_actor: string; p_action: string; p_severity?: number | null;
          p_problem_type?: string | null; p_photo_url?: string | null; p_note?: string | null;
        };
        Returns: RpcResult;
      };
      fruit_by_grade: {
        Args: { p_since?: string | null; p_zone?: string | null; p_side?: string | null; p_worker?: string | null; p_status?: ValidationStatus | null; p_sides?: string[] | null };
        Returns: Record<string, number>;
      };
      log_total: {
        Args: { p_since?: string | null; p_zone?: string | null; p_side?: string | null; p_task?: string | null; p_worker?: string | null; p_status?: ValidationStatus | null; p_sides?: string[] | null };
        Returns: number;
      };
    };
  };
}
