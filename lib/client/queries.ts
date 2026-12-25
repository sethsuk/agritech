"use client";

/**
 * Query hooks + response types for every page — one place that knows the API shapes
 * and cache keys. Pages call these instead of hand-rolling fetch() in useEffect.
 */
import { useQuery, keepPreviousData, type QueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { Side } from "@/lib/treeId";
import type { BloomProgressSide, DbZoneSpray, ProblemReportInboxRow, ZoneProblemProgress, GrowthNudgeTree, GrowthStage, GrowthStageEvent, GrowthTarget, OpenSeason, TodayPlanTree, AlertCategory, AlertStatus, AlertTier, CarePlanState, CareTodo, CaseTodo, DbAlert, DbProblemCaseAction, DbProblemType, DbTaskDefinition, DbTree, EffectiveTaskLog, ProblemCaseListRow, ProblemCaseLog, ProblemCaseState, ProblemPlanStep, SetState, TreeSummary, UserRole, ValidationStatus, WorkerLanguage, WorkerProblemTimeliness, WorkerTrustTier, ZoneTodo } from "@/types/database";
import type { WorkerReliability } from "@/lib/derived/reliability";

export const qk = {
  taskDefs: ["taskDefs"] as const,
  overview: ["overview"] as const,
  alerts: ["alerts"] as const,
  trees: ["trees"] as const,
  tree: (id: string) => ["tree", id] as const,
  workers: ["workers"] as const,
  worker: (id: string) => ["worker", id] as const,
  logs: (f: LogFilters) => ["logs", f] as const,
  logGrades: (f: Omit<LogFilters, "page">) => ["logGrades", f] as const,
  log: (id: string) => ["log", id] as const,
  workerTree: (id: string) => ["workerTree", id] as const,
  myLogs: ["myLogs"] as const,
  managers: ["managers"] as const,
  myLog: (id: string) => ["myLog", id] as const,
  farmConfig: ["farmConfig"] as const,
  today: ["today"] as const,
  problems: ["problems"] as const,
  plans: ["plans"] as const,
  zoneSprays: ["zoneSprays"] as const,
  work: (date: string, span: string) => ["work", date, span] as const,
  problem: (id: string) => ["problem", id] as const,
  problemReports: ["problemReports"] as const,
  problemReport: (id: string) => ["problemReport", id] as const,
  bloom: ["bloom"] as const,
  staffProgress: ["staffProgress"] as const,
};

/**
 * After a zone spray or its undo: the spray logs (or voids) treatments on many trees at once,
 * so every screen showing a tree's or case's to-dos, or counting records, is out of date.
 * Prefix keys: every tree / case page cached so far.
 */
export function invalidateSprayedTrees(queryClient: QueryClient) {
  for (const queryKey of [qk.zoneSprays, qk.today, ["tree"], ["workerTree"], qk.trees, qk.problems, ["problem"],
    ["work"], qk.overview, qk.myLogs]) {
    queryClient.invalidateQueries({ queryKey });
  }
}

/**
 * After one or more records on a tree are saved: every screen they change — a supervisor also
 * has the case, their tree page, the problem list, the dashboard and the work report cached.
 */
export function invalidateTreeLog(queryClient: QueryClient, treeId: string) {
  for (const queryKey of [qk.workerTree(treeId), qk.myLogs, qk.today, qk.tree(treeId), ["problem"],
    qk.problems, qk.problemReports, qk.overview, ["work"], qk.bloom, qk.staffProgress, qk.alerts]) {
    queryClient.invalidateQueries({ queryKey });
  }
}

// --- Shared ---

export function useTaskDefs() {
  return useQuery({
    queryKey: qk.taskDefs,
    queryFn: () => api<DbTaskDefinition[]>("/api/task-definitions"),
    // The "Who did it" options (042) are the farm's people: re-read them when a form opens
    // after 5 minutes, so a worker added on another phone shows up. Adding or editing a
    // worker on this device invalidates them at once.
    staleTime: 5 * 60_000,
  });
}

/** GET /api/trees/:id — a tree, its open sets, its live problem cases and their plan to-dos. */
export interface WorkerTree {
  tree: DbTree;
  sets: SetState[];
  cases: ProblemCaseState[];
  todos: CaseTodo[];
  /** Problem reports on this tree waiting for a supervisor to sort them (042). */
  waitingReports: number;
  /** Open care plans (030) and every step of them; `staff` may log staff-only steps. */
  plans: CarePlanState[];
  planTodos: CareTodo[];
  staff: boolean;
  /** The bloom → harvest guide (041): the open season (null = no first bloom recorded),
   *  what to look at with its likely stage, the active stages, this season's history. */
  season: OpenSeason | null;
  growthTargets: GrowthTarget[];
  stages: GrowthStage[];
  stageEvents: GrowthStageEvent[];
}

/** Worker view of a tree: the tree plus its OPEN sets with live remaining counts. */
export function useWorkerTree(treeId: string) {
  return useQuery({
    queryKey: qk.workerTree(treeId),
    queryFn: () => api<WorkerTree>(`/api/trees/${encodeURIComponent(treeId)}`),
    // Set counts change whenever anyone logs a harvest, so this stays fresher than the
    // Infinity default — but not 0: scan → tree page → task form → back used to fetch the
    // same tree 3–4 times in a minute. The scan page seeds it; a submit invalidates it.
    staleTime: 30_000,
  });
}

// --- Worker home (/today) ---

export type TodayTodo = CaseTodo & {
  problem: Pick<ProblemCaseState, "name_th" | "name_my" | "name_en" | "icon" | "severity">;
  ownZone: boolean;
};
/** GET /api/worker/today — lists come pre-sorted: assigned to me, my zones, the rest. */
export interface Today {
  today: string;
  staff: boolean;
  watering: (ZoneTodo & { ownZone: boolean; canUndo: boolean })[];
  todos: TodayTodo[];
  planTrees: TodayPlanTree[];
  planTreesTotal: number;
  /** "🌸 Go and check" (041): the first rows of growth_nudges, and the true total. */
  growthTrees: GrowthNudgeTree[];
  growthTreesTotal: number;
  stages: Pick<GrowthStage, "stage_id" | "icon" | "name_th" | "name_my" | "name_en">[];
}

export function useToday() {
  return useQuery({
    queryKey: qk.today,
    queryFn: () => api<Today>("/api/worker/today"),
    // Shared farm-wide work: another worker may tick something off, so refresh on return.
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

// --- Dashboard (dashboard_snapshot RPC) ---

type RangeCounts = { today: number; week: number; month: number; year: number; all: number };

export interface Overview {
  generatedAt: string;
  staleDays: number;
  bounds: { today: string; week: string; month: string; year: string };
  zones: { zone: string; side: Side; trees: number }[];
  logCounts: ({ zone: string; side: string } & RangeCounts)[];
  fruit: ({ zone: string; side: string; grade: string } & RangeCounts)[];
  alerts: {
    alert_id: string; tier: AlertTier; category: AlertCategory; subtype: string;
    tree_id: string | null; zone: string | null; side: string | null; created_at: string;
  }[];
  staleCounts: { zone: string; side: string; count: number }[];
  staleTrees: { tree_id: string; zone: string; side: string; last_log_at: string | null }[];
  overdueSets: {
    set_id: string; tree_id: string; zone: string; side: string; color: string;
    harvest_window_end: string; remaining: number;
  }[];
  recentLogs: {
    log_id: string; tree_id: string; zone: string; side: string; task_def_id: string;
    task_type: string; worker_name: string | null; submitted_at: string;
    validation_status: ValidationStatus; validation_flags: string[];
  }[];
  /** Live problem cases per zone side (024/025); the rows are still split by the old assignee (036), which nothing reads now. */
  problems: { zone: string; side: string; open: number; ready: number; overdue: number }[];
  /** Open cases with overdue to-dos, oldest first (≤ 100). */
  overdueProblems: {
    case_id: string; tree_id: string; zone: string; side: string; name_th: string; name_my: string;
    name_en: string; icon: string; severity: number | null; oldest_overdue: string;
  }[];
  /** One entry per live case reported today (Bangkok), for the "new today" tile. */
  newProblems: { zone: string; side: string }[];
  /** Per zone side: trees the bloom → harvest guide says to go and look at (041, 044). */
  treesToCheck?: { zone: string; side: string; trees: number }[];
  /** One row per worker report waiting to be sorted (042). */
  newReports?: { zone: string; side: string }[];
}

export function useOverview() {
  return useQuery({
    queryKey: qk.overview,
    queryFn: () => api<Overview>("/api/manager/overview"),
    // The snapshot is cheap now (rollups), so let it refresh itself a little: a tab left
    // open overnight shouldn't keep showing yesterday as "today".
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

// --- Alerts ---

export type AlertRow = DbAlert & {
  trees: { tree_id: string; zone: string; side: string } | null;
  workers: { worker_id: string; users: { display_name: string; display_name_en: string | null } | null } | null;
  /** The triggering log's problem case, if any — problem alerts open the case page. */
  task_logs: { case_id: string | null; problem_report_reviews: { report_log_id: string } | null } | null;
  /** A fraud alert about the viewer's own work: only an owner can decide it (`own_alert`). */
  own: boolean;
};

export function useAlerts() {
  return useQuery({
    queryKey: qk.alerts,
    queryFn: () => api<{ alerts: AlertRow[] }>("/api/manager/alerts").then((r) => r.alerts),
    // Like the dashboard snapshot: a tab left open must not keep showing old alerts while
    // the dashboard's counts (refreshed every minute) move on.
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

export type AlertStatusTab = Extract<AlertStatus, "open" | "resolved" | "dismissed">;

// --- Trees ---

export type TreeRow = Pick<DbTree, "tree_id" | "qr_code" | "zone" | "side" | "row_num" | "position" | "variety" | "status">
  & Pick<TreeSummary, "last_log_at" | "open_alerts" | "has_tier1_alert" | "open_sets">;

/** Zone list + stale threshold for the Trees / Logs filters — tiny, cached for the session. */
export function useFarmConfig() {
  return useQuery({
    queryKey: qk.farmConfig,
    queryFn: () => api<{ zones: string[]; staleDays: number }>("/api/manager/farm-config"),
  });
}

export function useTrees() {
  return useQuery({
    queryKey: qk.trees,
    queryFn: () => api<{ trees: TreeRow[] }>("/api/manager/trees").then((r) => r.trees),
  });
}

export interface TreeDetail {
  tree: DbTree;
  summary: TreeSummary | null;
  sets: SetState[];
  recentLogs: Pick<EffectiveTaskLog, "log_id" | "task_def_id" | "task_type" | "worker_name" | "submitted_at" | "validation_status" | "validation_flags">[];
  openAlerts: Pick<DbAlert, "alert_id" | "tier" | "category" | "subtype" | "created_at">[];
  cases: Pick<ProblemCaseListRow, "case_id" | "problem_type_id" | "name_th" | "name_my" | "name_en" | "icon" | "status"
    | "severity" | "opened_at" | "closed_at" | "overdue_count" | "oldest_overdue" | "next_due" | "due_now">[];
  /** Each case's next treatment still to do (its products, or `no_product`). */
  nextTreats: CaseTodo[];
  /** The tree's open care plans (030) and their steps. */
  plans: CarePlanState[];
  planTodos: CareTodo[];
  /** Zone sprays (031) that covered this tree, newest first (≤ 10). */
  zoneSprays: (Pick<DbZoneSpray, "spray_id" | "row_from" | "row_to" | "whole_zone" | "spray_kind" | "spray_kinds" | "problem_type_id" | "products" | "note" | "sprayed_at"> & { worker_name: string })[];
}

export function useTreeDetail(treeId: string) {
  return useQuery({
    queryKey: qk.tree(treeId),
    queryFn: () => api<TreeDetail>(`/api/manager/trees/${encodeURIComponent(treeId)}`),
    // Workers report problems on this tree from their own phones; with the Infinity default
    // a supervisor who had opened the tree earlier never saw them (AL2-4, Dec 2026).
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

// --- Workers ---

export interface WorkerRow {
  worker_id: string;
  /** workers/supervisors both have a workers row; the Workers page lists only role "worker". */
  language: WorkerLanguage;
  active: boolean;
  trust_tier: WorkerTrustTier;
  /** Their team: the supervisor's user id (039). */
  supervisor_id: string | null;
  created_at: string;
  users: { display_name: string; display_name_en: string | null; role: UserRole } | null;
  reliability: WorkerReliability;
  /** Problem treatments/checks they were ticked on as a doer: last 90 days and all time (042 worker_jobs). */
  jobs: WorkerJobs;
}

export interface WorkerJobs { recent: number; total: number }

export function useWorkers() {
  return useQuery({
    queryKey: qk.workers,
    queryFn: () => api<{ workers: WorkerRow[] }>("/api/manager/workers").then((r) => r.workers),
  });
}

export interface WorkerDetail {
  worker: {
    worker_id: string; language: WorkerLanguage; active: boolean; trust_tier: WorkerTrustTier;
    trust_tier_set_by: string; trust_tier_changed_at: string; supervisor_id: string | null;
    users: { id: string; display_name: string; display_name_en: string | null; role: string } | null;
  };
  recentLogs: Pick<EffectiveTaskLog, "log_id" | "task_def_id" | "task_type" | "tree_id" | "submitted_at" | "validation_status" | "validation_flags">[];
  reliability: WorkerReliability;
  timeliness: Omit<WorkerProblemTimeliness, "worker_id">;
  /** Problem jobs they were ticked on (042). */
  jobs: WorkerJobs;
}

export function useWorkerDetail(workerId: string) {
  return useQuery({
    queryKey: qk.worker(workerId),
    queryFn: () => api<WorkerDetail>(`/api/manager/workers/${workerId}`),
  });
}

// --- Problems (manager) ---

/** GET /api/zone-sprays — the last 14 days' zone sprays (031), newest first. */
export type ZoneSprayRow = DbZoneSpray & { worker_name: string; canUndo: boolean };
export function useZoneSprays() {
  return useQuery({
    queryKey: qk.zoneSprays,
    queryFn: () => api<{ sprays: ZoneSprayRow[] }>("/api/zone-sprays").then((r) => r.sprays),
    staleTime: 30_000,
  });
}

/** GET /api/manager/plans — every open care plan (030). */
export function usePlans() {
  return useQuery({
    queryKey: qk.plans,
    queryFn: () => api<{ plans: CarePlanState[] }>("/api/manager/plans").then((r) => r.plans),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useProblems() {
  return useQuery({
    queryKey: qk.problems,
    queryFn: () => api<{ cases: ProblemCaseListRow[] }>("/api/manager/problems").then((r) => r.cases),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

/** Worker reports waiting for a supervisor to sort them (042), newest first, in scope. */
export function useProblemReports() {
  return useQuery({
    queryKey: qk.problemReports,
    queryFn: () => api<{ reports: ProblemReportInboxRow[] }>("/api/manager/problems/reports").then((r) => r.reports),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

/** One report to sort: the report (sorted or not), the tree's live problems, the problem list. */
export interface ProblemReportDetail {
  report: ProblemReportInboxRow;
  review: { outcome: "cases" | "no_problem"; at: string; note: string | null; actor_name: string | null } | null;
  cases: { case_id: string; problem_type_id: string; plan_started_at: string | null }[];
  liveCases: Pick<ProblemCaseState, "case_id" | "problem_type_id" | "name_th" | "name_my" | "name_en" | "icon" | "severity" | "status">[];
  problemTypes: Pick<DbProblemType, "problem_type_id" | "problem_group" | "name_th" | "name_my" | "name_en" | "icon">[];
  /** Every active problem's plan steps, in plan order — previewed under each picked problem. */
  steps: ProblemPlanStep[];
}

export function useProblemReport(logId: string) {
  return useQuery({
    queryKey: qk.problemReport(logId),
    queryFn: () => api<ProblemReportDetail>(`/api/manager/problems/reports/${logId}`),
    staleTime: 30_000,
  });
}

export interface BloomData {
  /** One row per zone side in scope (042 bloom_progress). */
  sides: BloomProgressSide[];
  stages: Pick<GrowthStage, "stage_id" | "sort" | "level" | "icon" | "name_th" | "name_my" | "name_en">[];
}

/** The Bloom page (042 bloom_progress). */
export function useBloom() {
  return useQuery({
    queryKey: qk.bloom,
    queryFn: () => api<BloomData>("/api/manager/bloom"),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

export type { ZoneProblemProgress };

export interface ProblemDetail {
  case: ProblemCaseState;
  logs: Pick<ProblemCaseLog, "log_id" | "task_def_id" | "task_type" | "step_id" | "worker_id" | "worker_name"
    | "submitted_at" | "form_data" | "validation_status" | "validation_flags" | "latest_correction_id">[];
  actions: (Omit<DbProblemCaseAction, "case_id" | "actor"> & { users: { display_name: string; display_name_en: string | null } | null })[];
  todos: CaseTodo[];
  problemTypes: Pick<DbProblemType, "problem_type_id" | "problem_group" | "name_th" | "name_my" | "name_en" | "icon">[];
}

export function useProblem(caseId: string) {
  return useQuery({
    queryKey: qk.problem(caseId),
    queryFn: () => api<ProblemDetail>(`/api/manager/problems/${caseId}`),
    staleTime: 30_000,
  });
}

// --- Logs ---

export interface LogFilters {
  range: string;
  zone: string;
  task: string;
  worker: string;
  status: string;
  page: number;
}

export interface LogsPage {
  logs: Pick<EffectiveTaskLog, "log_id" | "tree_id" | "zone" | "side" | "task_def_id" | "task_type" | "worker_id" | "worker_name" | "submitted_at" | "validation_status" | "validation_flags" | "form_data" | "latest_correction_id" | "qr_value">[];
  total: number;
  page: number;
  pageSize: number;
}

export function useLogs(filters: LogFilters) {
  const qs = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => v !== "" && v !== undefined).map(([k, v]) => [k, String(v)]),
  );
  return useQuery({
    queryKey: qk.logs(filters),
    queryFn: () => api<LogsPage>(`/api/manager/logs?${qs}`),
    placeholderData: keepPreviousData,
  });
}

/** Fruit by grade for the Logs filters (rollup-backed). Independent of the page number. */
export function useLogGrades(filters: Omit<LogFilters, "page">, enabled: boolean) {
  const qs = new URLSearchParams(
    Object.entries({ ...filters, grades: "1" }).filter(([, v]) => v !== "").map(([k, v]) => [k, String(v)]),
  );
  return useQuery({
    queryKey: qk.logGrades(filters),
    queryFn: () => api<{ fruitByGrade: Record<string, number> }>(`/api/manager/logs?${qs}`).then((r) => r.fruitByGrade),
    enabled,
  });
}

export interface LogDetail {
  /** The record's step uses no product (040): the correction form hides the picker. */
  hideProduct?: boolean;
  rootId: string;
  effective: EffectiveTaskLog | null;
  root: {
    log_id: string; tree_id: string; task_def_id: string; task_type: string; worker_id: string; submitted_at: string;
    gps_delta_meters: number | string | null; photo_url: string | null; validation_flags: string[];
    form_data: Record<string, unknown>; worker_name: string | null;
    /** "" = logged without a QR scan (opened from a to-do; not flagged — owner's ruling). */
    qr_value: string;
    /** The set a harvest / fruit check was logged against (null for other tasks). */
    set: { color: string; bloom_date: string } | null;
  };
  trail: {
    log_id: string; correction_type: "correction" | "void" | null; correction_reason: string | null;
    submitted_at: string; form_data: Record<string, unknown>;
    validation_status: ValidationStatus; validation_flags: string[];
    /** Who made a correction/void — the worker or a manager (null on the original). */
    amended_by_name: string | null;
  }[];
  alerts: { alert_id: string; tier: AlertTier; subtype: string; status: AlertStatus; created_at: string }[];
}

export function useLogDetail(logId: string) {
  return useQuery({ queryKey: qk.log(logId), queryFn: () => api<LogDetail>(`/api/manager/logs/${logId}`) });
}

// --- Owner: managers ---

/** The Staff page's rows: admins and supervisors (role `manager`) with a supervisor's zones. */
export interface ManagerRow {
  id: string; role: "admin" | "manager"; zoneSides: string[];
  displayName: string; email: string | null; active: boolean;
}

/** Problem progress per zone side, for the Staff page (042 zone_problem_progress). */
export function useStaffProgress() {
  return useQuery({
    queryKey: qk.staffProgress,
    queryFn: () => api<{ zones: ZoneProblemProgress[] }>("/api/owner/managers/progress").then((r) => r.zones),
    staleTime: 60_000,
  });
}

export function useManagers() {
  return useQuery({
    queryKey: qk.managers,
    queryFn: () => api<{ managers: ManagerRow[] }>("/api/owner/managers").then((r) => r.managers),
  });
}

// --- Worker: my records ---

export type MyLogRow = import("@/types/database").DbTaskLog & { amendmentCount: number; voided: boolean };

export function useMyLogs() {
  return useQuery({
    queryKey: qk.myLogs,
    queryFn: () => api<{ logs: MyLogRow[] }>("/api/my-logs").then((r) => r.logs),
    staleTime: 0, // a worker expects their just-submitted record to be there
  });
}

/** One of the worker's records with its full trail (original + corrections + void). */
export function useMyLogTrail(logId: string) {
  return useQuery({
    queryKey: qk.myLog(logId),
    queryFn: () => api<{ rootLogId: string; trail: import("@/types/database").DbTaskLog[]; hideProduct?: boolean }>(`/api/my-logs/${logId}`),
    staleTime: 0,
  });
}

// --- Daily work report (/work) ---

/** GET /api/manager/work — one day's (or week's) work per zone side, and what's outstanding now. */
export interface WorkReport {
  today: string;
  date: string;
  span: "day" | "week";
  /** The Bangkok days covered (the week runs Monday–Sunday). */
  from: string;
  to: string;
  zones: { zone: string; side: string; trees: number }[];
  watering: {
    routine_log_id: string; zone: string; side: string; day: string; worker_id: string; worker_name: string;
    duration_minutes: number | null; note: string | null; created_at: string;
  }[];
  sprays: (Pick<DbZoneSpray, "spray_id" | "zone" | "side" | "row_from" | "row_to" | "whole_zone" | "spray_kind"
    | "problem_type_id" | "products" | "amount" | "unit" | "photo_urls" | "note" | "worker_id" | "sprayed_at" | "voided_at">
    & { worker_name: string; day: string; spray_kinds?: string[] })[];
  logs: Pick<EffectiveTaskLog, "log_id" | "tree_id" | "zone" | "side" | "task_def_id" | "task_type" | "worker_id"
    | "worker_name" | "submitted_at" | "validation_status" | "qr_value">[];
  /** Problem-case to-dos due today or overdue, as /today shows them (current, not as of `date`). */
  caseTodos: {
    todo_key: string; case_id: string; tree_id: string; zone: string; side: string; kind: "treat" | "check";
    due_date: string; overdue: boolean;
    problem: { name_th: string; name_my: string; name_en: string; icon: string };
  }[];
  /** Care-plan steps whose window has started and aren't done (current). */
  careTodos: Pick<CareTodo, "todo_key" | "plan_id" | "tree_id" | "zone" | "side" | "step_id" | "title_th" | "title_my"
    | "title_en" | "end_date" | "overdue" | "staff_only">[];
  /** Product names by register id, for the sprays. */
  products: Record<string, { th: string; my: string; en: string }>;
}

export function useWorkReport(date: string, span: "day" | "week") {
  return useQuery({
    queryKey: qk.work(date, span),
    queryFn: () => api<WorkReport>(`/api/manager/work?date=${date}&span=${span}`),
    // Work is logged all day: a supervisor checking in the afternoon should see the morning's.
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}
