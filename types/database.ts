// Hand-written types matching our SQL schema.
// Run `supabase gen types typescript` to regenerate automatically after schema changes.

import type { Side } from "@/lib/treeId";

export type UserRole = "worker" | "manager" | "owner";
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
export type ProductCategory = "fertilizer" | "fungicide" | "insecticide" | "bio" | "soil_amendment" | "other";
export type ProductForm = "powder" | "liquid" | "granule" | "flake";
export type ProductStatus = "unverified" | "verified" | "retired";
export type TreeSizeClass = "small" | "medium" | "large";
export type PlanAnchor = "case_opened" | "planted" | "bloom" | "harvest_end";
export type PlanStatus = "draft" | "active" | "retired";
export type PlanStepKind = "inspect" | "apply" | "other";
export type CaseStatus = "open" | "closure_proposed" | "resolved" | "cancelled";
/** 1 starting · 2 moderate · 3 severe · 4 critical. */
export type CaseSeverity = 1 | 2 | 3 | 4;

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
  | "toggle";

/** task_definitions.task_type values the code branches on. */
export type TaskType =
  | "fertilizer"
  | "watering"
  | "bloom_log"
  | "pest_inspection"
  | "soil_check"
  | "fruit_check"
  | "harvest"
  // Cases (027) — seeded inactive until the worker UI ships (T-026)
  | "problem_report"
  | "case_inspection"
  | "treatment_application"
  | "case_checklist";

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
}

// DB row shapes

export interface DbUser {
  id: string;
  role: UserRole;
  display_name: string;
  created_at: string;
  updated_at: string;
}

export interface DbWorker {
  worker_id: string;
  language: WorkerLanguage;
  assigned_zones: string[];
  active: boolean;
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
  planted_date: string;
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
  /** Case step this record completes (root log only; a correction never changes it) — 026. */
  case_id: string | null;
  step_id: string | null;
  occurrence: number | null;
  /** Product actually applied (a correction row carries the corrected values) — 026. */
  product_id: string | null;
  product_amount: number | null;
  product_unit: string | null;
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
  created_at: string;
  updated_at: string;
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

/** The farm's product register (024). `product_id` is the register number, e.g. "R046". */
export interface DbProduct {
  product_id: string;
  name: string;
  generic_name: string | null;
  category: ProductCategory;
  form: ProductForm;
  label_rate: string | null;
  farm_rate: string | null;
  measure_hint: string | null;
  mixing_method: string | null;
  interval_days: number | null;
  max_applications: number | null;
  phi_days: number | null;
  rei_hours: number | null;
  group_code: string | null;
  status: ProductStatus;
  verified_by: string | null;
  verified_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** Per-tree dose of a product for one tree size class (024). */
export interface DbProductDose {
  product_id: string;
  size_class: TreeSizeClass;
  amount: number;
  unit: string;
}

/** A problem a tree can have (025). Burmese/English fall back to Thai until translated. */
export interface DbProblemType {
  problem_code: string;
  name_th: string;
  name_my: string | null;
  name_en: string | null;
  icon: string | null;
  symptoms_th: string | null;
  closure_criteria_th: string | null;
  default_followup_days: number | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** One version of a care plan (025). Only drafts are editable; one active version per plan. */
export interface DbPlan {
  plan_id: string;
  version: number;
  anchor: PlanAnchor;
  problem_code: string | null;
  title_th: string | null;
  title_my: string | null;
  title_en: string | null;
  status: PlanStatus;
  note: string | null;
  created_by: string | null;
  created_at: string;
  activated_at: string | null;
  retired_at: string | null;
}

/** A step of a plan version, due `offset_day` days after the plan's anchor date (025). */
export interface DbPlanStep {
  step_id: string;
  plan_id: string;
  version: number;
  step_code: string;
  offset_day: number;
  repeat_every_days: number | null;
  repeat_count: number | null;
  kind: PlanStepKind;
  action_th: string;
  action_my: string | null;
  action_en: string | null;
  photo_required: boolean;
  approval_required: boolean;
}

/** A product an 'apply' step allows, in preference order (025). */
export interface DbPlanStepProduct {
  step_id: string;
  product_id: string;
  rank: number;
}

/** One problem on one tree, running a pinned plan version (026). Written only by RPCs. */
export interface DbCase {
  case_id: string;
  tree_id: string;
  problem_code: string;
  plan_id: string;
  plan_version: number;
  status: CaseStatus;
  opened_at: string;
  opened_by: string;
  opened_severity: CaseSeverity;
  source_log_id: string | null;
  closed_at: string | null;
  closed_by: string | null;
  close_note: string | null;
  reopens_case_id: string | null;
  created_at: string;
  updated_at: string;
}

/** One live record that belongs to a case, with its current (corrected) product (026). */
export interface EffectiveCaseLog {
  log_id: string;
  tree_id: string;
  task_type: string;
  worker_id: string;
  submitted_at: string;
  validation_status: ValidationStatus;
  form_data: Record<string, unknown>;
  case_id: string;
  step_id: string | null;
  occurrence: number | null;
  product_id: string | null;
  product_amount: number | null;
  product_unit: string | null;
  latest_correction_id: string | null;
}

/** A product offered on an apply to-do, with this tree's dose (028). */
export interface CareTodoProduct {
  product_id: string;
  name: string;
  status: ProductStatus;
  rank: number;
  farm_rate: string | null;
  measure_hint: string | null;
  dose_amount: number | null;
  dose_unit: string | null;
}

/** One step occurrence a tree still needs, due within 7 days or overdue (028, derived). */
export interface CareTodo {
  tree_id: string;
  zone: string;
  side: string;
  row_num: number;
  position: number;
  case_id: string;
  problem_code: string;
  case_status: CaseStatus;
  plan_id: string;
  plan_version: number;
  step_id: string;
  step_code: string;
  kind: PlanStepKind;
  occurrence: number;
  action_th: string;
  action_my: string | null;
  action_en: string | null;
  photo_required: boolean;
  approval_required: boolean;
  due_on: string;
  state: "overdue" | "due" | "upcoming";
  size_class: TreeSizeClass;
  blocked_reason: "no_product" | "product_unverified" | "awaiting_approval" | null;
  products: CareTodoProduct[];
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
      product_doses: Table<DbProductDose>;
      problem_types: Table<DbProblemType>;
      plans: Table<DbPlan>;
      plan_steps: Table<DbPlanStep>;
      plan_step_products: Table<DbPlanStepProduct>;
      cases: Table<DbCase>;
    };
    Views: {
      effective_task_logs: { Row: Flatten<EffectiveTaskLog>; Relationships: [] };
      set_state: { Row: Flatten<SetState>; Relationships: [] };
      worker_stats: { Row: Flatten<WorkerStats>; Relationships: [] };
      tree_summary: { Row: Flatten<TreeSummary>; Relationships: [] };
      effective_case_logs: { Row: Flatten<EffectiveCaseLog>; Relationships: [] };
      care_todos: { Row: Flatten<CareTodo>; Relationships: [] };
    };
    Functions: {
      submit_task_log: { Args: { p: Record<string, unknown> }; Returns: RpcResult };
      correct_task_log: {
        Args: {
          p_log_id: string; p_actor: string; p_staff: boolean; p_form: Record<string, unknown>;
          p_flags: string[]; p_reason: string;
        };
        Returns: RpcResult;
      };
      void_task_log: { Args: { p_log_id: string; p_actor: string; p_staff: boolean; p_reason: string }; Returns: RpcResult };
      dashboard_snapshot: { Args: { p_stale_days: number }; Returns: unknown };
      manager_set_failed: { Args: { p_set: string; p_failed: boolean }; Returns: RpcResult };
      verify_product: { Args: { p_product: string; p_by: string }; Returns: RpcResult };
      activate_plan: { Args: { p_plan: string; p_version: number }; Returns: RpcResult };
      retire_plan: { Args: { p_plan: string; p_version: number }; Returns: RpcResult };
      manager_open_case: {
        Args: { p_tree: string; p_problem: string; p_severity: CaseSeverity; p_by: string; p_note?: string | null; p_opened_at?: string | null; p_reopens?: string | null };
        Returns: RpcResult;
      };
      manager_resolve_case: { Args: { p_case: string; p_by: string; p_note?: string | null }; Returns: RpcResult };
      manager_continue_case: { Args: { p_case: string; p_by: string; p_note?: string | null }; Returns: RpcResult };
      manager_cancel_case: { Args: { p_case: string; p_by: string; p_note: string }; Returns: RpcResult };
      manager_relapse_case: { Args: { p_case: string; p_severity: CaseSeverity; p_by: string; p_note?: string | null }; Returns: RpcResult };
      tree_size_class_for: { Args: { p_planted: string; p_on: string }; Returns: TreeSizeClass };
      fruit_by_grade: {
        Args: { p_since?: string | null; p_zone?: string | null; p_side?: string | null; p_worker?: string | null; p_status?: ValidationStatus | null };
        Returns: Record<string, number>;
      };
      log_total: {
        Args: { p_since?: string | null; p_zone?: string | null; p_side?: string | null; p_task?: string | null; p_worker?: string | null; p_status?: ValidationStatus | null };
        Returns: number;
      };
    };
  };
}
