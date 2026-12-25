import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFieldWork } from "@/lib/auth/gate";
import { randomUUID } from "crypto";
import { signToken, verifyToken, type LogTokenPayload } from "@/lib/logToken";
import { photoDecisionFor } from "@/lib/photoAudit";
import type { DbWorker, DbTaskDefinition, WorkerTrustTier } from "@/types/database";
import { skipValidation } from "@/lib/validation/skip";

const BodySchema = z.object({
  treeId: z.string(),
  taskDefId: z.string(),
  qrScannedAt: z.string().datetime(),
  /** The form's previous token (expired, or from a restored draft) — see renewal below. */
  previousToken: z.string().optional(),
  /** Problem treatment / check forms: the case, and the plan step (omitted = an extra one). */
  caseId: z.string().uuid().optional(),
  stepId: z.string().max(100).optional(),
  /** Care-plan step forms (030): the plan; stepId is then the plan step. */
  planId: z.string().uuid().optional(),
  /** "I did this" on a growth stage (041): the stage, and the ribbon group for a group stage. */
  stageId: z.string().max(100).optional(),
  setId: z.string().uuid().optional(),
  /** The treatment form for everything due on the tree (045) — instead of caseId + stepId. */
  wholeTree: z.boolean().optional(),
});

/** Task types logged against a problem case (024). */
const CASE_TASK_TYPES = ["problem_treat", "problem_check"];
/** Task types logged against a care-plan step (030). */
const PLAN_TASK_TYPES = ["care_task", "care_group", "care_pest_check", "care_approval"];

const TOKEN_TTL_MINUTES = 60;
/** How long after first opening a form its token can still be renewed. */
const RENEW_WINDOW_HOURS = 12;

/**
 * POST /api/start-log
 *
 * Called when a worker opens a task form (after QR scan). The server decides
 * photo_required and returns a signed token binding that decision, the form-open time
 * and the QR-scan time. The token must accompany the submit-log call.
 */
/** The only forms a worker may open (042). */
const WORKER_TASK_TYPES = ["problem_report", "problem_treat", "problem_check"];

export async function POST(request: Request) {
  const gate = await requireFieldWork(); // also refuses deactivated workers
  if (!gate.ok) return gate.response;
  const { admin, userId, role } = gate;

  const body = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const { treeId, taskDefId } = parsed.data;

  const [{ data: taskDef }, { data: tree }, { data: worker }] = await Promise.all([
    admin.from("task_definitions").select("*").eq("task_def_id", taskDefId).eq("active", true)
      .maybeSingle<DbTaskDefinition>(),
    admin.from("trees").select("tree_id").eq("tree_id", treeId).eq("status", "active").maybeSingle(),
    admin.from("workers").select("trust_tier").eq("worker_id", userId)
      .maybeSingle<Pick<DbWorker, "trust_tier">>(),
  ]);
  if (!taskDef) return NextResponse.json({ error: "task_not_found" }, { status: 404 });
  if (!tree) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });
  // Workers only report problems and, when their supervisor tells them to, record that
  // problem's treatment or check (farm, Dec 2026). Every other form is a supervisor's.
  if (role === "worker" && !WORKER_TASK_TYPES.includes(taskDef.task_type)) {
    return NextResponse.json({ error: "staff_only_task" }, { status: 403 });
  }

  // A treatment / check belongs to one live case on this tree, and optionally to one of its
  // plan's steps of the matching kind. submit_task_log re-checks all of this at submit time.
  const caseId = parsed.data.caseId ?? null;
  const stepId = parsed.data.stepId ?? null;
  const planId = parsed.data.planId ?? null;
  const stageId = parsed.data.stageId ?? null;
  const setId = parsed.data.setId ?? null;
  const wholeTree = parsed.data.wholeTree ?? false;
  // The step uses no product (040): the form hides its product picker.
  let hideProduct = false;
  if (wholeTree) {
    // All of the tree's due treatments on one form: which problems is decided on the form, and
    // submit_tree_treatments checks each one.
    if (taskDef.task_type !== "problem_treat" || caseId || stepId || planId || stageId || setId) {
      return NextResponse.json({ error: "bad_request" }, { status: 400 });
    }
  } else if (taskDef.task_type === "stage_check") {
    // A growth stage (041): an active stage done by "I did this" (not one with its own form),
    // on the tree's open season — or, for a group stage, an open ribbon group on this tree.
    // submit_task_log re-checks it (check_stage_log).
    if (!stageId || caseId || stepId || planId) return NextResponse.json({ error: "invalid_stage" }, { status: 422 });
    const { data: stage } = await admin.from("growth_stages").select("level, no_product, records_with")
      .eq("stage_id", stageId).eq("active", true)
      .maybeSingle<{ level: "tree" | "group"; no_product: boolean; records_with: string | null }>();
    if (!stage || stage.records_with || (stage.level === "group") !== !!setId) {
      return NextResponse.json({ error: "invalid_stage" }, { status: 422 });
    }
    if (setId) {
      const { data: set } = await admin.from("sets").select("set_id").eq("set_id", setId).eq("tree_id", treeId)
        .is("closed_at", null).maybeSingle();
      if (!set) return NextResponse.json({ error: "set_not_open" }, { status: 409 });
    } else {
      const { data: season } = await admin.from("open_seasons").select("has_groups").eq("tree_id", treeId)
        .maybeSingle<{ has_groups: boolean }>();
      if (!season) return NextResponse.json({ error: "no_bloom_recorded" }, { status: 409 });
    }
    hideProduct = stage.no_product;
  } else if (stageId || setId) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  } else if (PLAN_TASK_TYPES.includes(taskDef.task_type)) {
    // A care-plan step: this tree's open plan, one of its steps that opens this form, a
    // supervisor for staff-only steps. submit_task_log re-checks all of it (and "done").
    if (!planId || !stepId || caseId) return NextResponse.json({ error: "plan_not_open" }, { status: 409 });
    const { data: plan } = await admin.from("care_plans").select("plan_type_id, status")
      .eq("plan_id", planId).eq("tree_id", treeId).maybeSingle<{ plan_type_id: string; status: string }>();
    if (!plan || plan.status !== "open") return NextResponse.json({ error: "plan_not_open" }, { status: 409 });
    const { data: step } = await admin.from("care_plan_steps").select("staff_only, no_product")
      .eq("step_id", stepId).eq("plan_type_id", plan.plan_type_id).eq("task_def_id", taskDefId).eq("active", true)
      .maybeSingle<{ staff_only: boolean; no_product: boolean }>();
    if (!step) return NextResponse.json({ error: "invalid_step" }, { status: 422 });
    hideProduct = step.no_product;
    if (step.staff_only && role === "worker") return NextResponse.json({ error: "step_staff_only" }, { status: 403 });
    // Refuse a done or not-yet-started step now, before the worker fills in the form and
    // takes photos (submit re-checks both).
    const { data: state } = await admin.from("care_todos").select("done, visible")
      .eq("plan_id", planId).eq("step_id", stepId).maybeSingle<{ done: boolean; visible: boolean }>();
    if (state?.done) return NextResponse.json({ error: "step_already_done" }, { status: 409 });
    if (state && !state.visible) return NextResponse.json({ error: "step_not_started" }, { status: 409 });
  } else if (planId) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  } else if (CASE_TASK_TYPES.includes(taskDef.task_type)) {
    if (!caseId) return NextResponse.json({ error: "case_not_open" }, { status: 409 });
    const { data: pcase } = await admin.from("problem_cases").select("problem_type_id, status")
      .eq("case_id", caseId).eq("tree_id", treeId).maybeSingle<{ problem_type_id: string; status: string }>();
    if (!pcase || !["open", "ready_to_close"].includes(pcase.status)) {
      return NextResponse.json({ error: "case_not_open" }, { status: 409 });
    }
    if (stepId) {
      const { data: step } = await admin.from("problem_steps").select("no_product")
        .eq("step_id", stepId).eq("problem_type_id", pcase.problem_type_id)
        .eq("kind", taskDef.task_type === "problem_treat" ? "treat" : "check").maybeSingle<{ no_product: boolean }>();
      if (!step) return NextResponse.json({ error: "invalid_step" }, { status: 422 });
      hideProduct = step.no_product;
    }
  } else if (caseId || stepId) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // Least-trusted default: an unknown/missing worker row gets the highest audit rate.
  const trustTier: WorkerTrustTier = worker?.trust_tier ?? "audit";

  // Deterministic per worker/tree/task/day — reopening the form can't reroll it.
  const { photoRequired, photoRequirementReason, auditSeed } = photoDecisionFor(
    taskDef.photo_policy_mode,
    trustTier,
    { workerId: userId, treeId, taskDefId },
    skipValidation(),
  );

  const now = new Date();
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MINUTES * 60 * 1000).toISOString();

  // Renewal: an expired (or draft-restored) token for the SAME worker, tree and task keeps
  // its original form-open / QR-scan times, photo decision and submission id. A fresh
  // formOpenedAt would make a worker whose fields are already filled in look like they
  // completed the task in seconds (completion_too_fast), and a fresh submission id would
  // defeat duplicate protection if the first attempt actually went through.
  const prev = parsed.data.previousToken ? verifyToken(parsed.data.previousToken, { allowExpired: true }) : null;
  const renewable: LogTokenPayload | null =
    prev?.ok &&
    prev.payload.workerId === userId && prev.payload.treeId === treeId && prev.payload.taskDefId === taskDefId &&
    (prev.payload.caseId ?? null) === caseId && (prev.payload.stepId ?? null) === stepId &&
    (prev.payload.planId ?? null) === planId &&
    (prev.payload.stageId ?? null) === stageId && (prev.payload.setId ?? null) === setId &&
    (prev.payload.wholeTree ?? false) === wholeTree &&
    now.getTime() - Date.parse(prev.payload.formOpenedAt) < RENEW_WINDOW_HOURS * 3_600_000
      ? prev.payload
      : null;

  // A scan time in the future (clock skew, tampering) is clamped to now, and one older than
  // the renewal window to that window — a scan "a day ago" can't hide a rushed record.
  const oldest = new Date(now.getTime() - RENEW_WINDOW_HOURS * 3_600_000);
  const sent = new Date(parsed.data.qrScannedAt);
  const scanned = sent < oldest ? oldest : sent;
  const payload: LogTokenPayload = renewable
    ? { ...renewable, expiresAt }
    : {
        workerId: userId,
        treeId,
        taskDefId,
        photoRequired,
        photoRequirementReason,
        auditSeed,
        formOpenedAt: now.toISOString(),
        qrScannedAt: (scanned > now ? now : scanned).toISOString(),
        submissionId: randomUUID(),
        caseId,
        stepId,
        planId,
        stageId,
        setId,
        wholeTree,
        expiresAt,
      };
  const token = signToken(payload);

  return NextResponse.json({
    logToken: token,
    photoRequired: payload.photoRequired,
    photoRequirementReason: payload.photoRequirementReason,
    formOpenedAt: payload.formOpenedAt,
    workerTrustTier: trustTier,
    renewed: renewable !== null,
    hideProduct,
  });
}
