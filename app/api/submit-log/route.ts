import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFieldWork } from "@/lib/auth/gate";
import { verifyToken } from "@/lib/logToken";
import { validate } from "@/lib/validation";
import { normalizeFormData } from "@/lib/validation/normalize";
import { hydrateTaskDef } from "@/lib/server/taskDefs";
import { stepHidesProduct, withoutProduct } from "@/lib/server/stepProducts";
import { isOwnPhotoUrl, photoFieldsAreOwn } from "@/lib/server/photos";
import type { DbTree, DbTaskDefinition } from "@/types/database";

const BodySchema = z.object({
  logToken: z.string(),
  /** null = the form was opened without a scan (from a to-do on the worker home list). */
  qrValue: z.string().nullable(),
  gpsLat: z.number().nullable(),
  gpsLong: z.number().nullable(),
  gpsAccuracy: z.number().nonnegative().max(100000).nullable().optional(),
  formData: z.record(z.string(), z.unknown()),
  photoUrl: z.string().url().nullable().optional(),
  notesText: z.string().nullable().optional(),
});

/** Status for each domain error code submit_task_log can return. */
const RPC_ERROR_STATUS: Record<string, number> = {
  tree_not_found: 404,
  ribbon_in_use: 409,
  set_not_open: 409,
  fruit_count_exceeds_remaining: 422,
  invalid_fruit_count: 422,
  invalid_color: 422,
  empty_harvest: 422,
  invalid_problem_type: 422,
  problem_already_open: 409,
  problem_already_reported: 409,
  case_not_open: 409,
  invalid_step: 422,
  plan_not_open: 409,
  step_staff_only: 403,
  step_already_done: 409,
  step_not_started: 409,
  // 041: the bloom → harvest guide
  bloom_already_recorded: 409,
  no_bloom_recorded: 409,
  empty_ribbons: 422,
  invalid_stage: 422,
};

/**
 * POST /api/submit-log
 *
 * Verifies the signed token, runs fraud validation (presence / timing / fields /
 * bounds), then hands the log to the submit_task_log RPC, which inserts it together
 * with every consequence — set creation/closure, pest/fraud/over-harvest alerts — in
 * ONE transaction. There are no fire-and-forget side effects to lose.
 *
 * Errors are `{ error: <code>, ...details }`; the client maps codes to translated text.
 */
export async function POST(request: Request) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const body = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const { logToken, qrValue, gpsLat, gpsLong, gpsAccuracy, photoUrl, notesText } = parsed.data;

  const verified = verifyToken(logToken);
  if (!verified.ok) {
    return NextResponse.json(
      { error: verified.reason === "expired" ? "token_expired" : "token_invalid" },
      { status: verified.reason === "expired" ? 410 : 400 },
    );
  }
  const token = verified.payload;
  if (token.workerId !== userId) {
    return NextResponse.json({ error: "token_invalid" }, { status: 403 });
  }

  // Enforce the photo decision the server made when the form was opened.
  if (token.photoRequired && !photoUrl) {
    return NextResponse.json({ error: "photo_required" }, { status: 400 });
  }
  // Only accept photos from this worker's own folder in our bucket — not arbitrary URLs.
  if (photoUrl && !isOwnPhotoUrl(photoUrl, userId)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const [{ data: tree }, { data: rawDef }] = await Promise.all([
    admin.from("trees").select("*").eq("tree_id", token.treeId).maybeSingle<DbTree>(),
    admin.from("task_definitions").select("*").eq("task_def_id", token.taskDefId).maybeSingle<DbTaskDefinition>(),
  ]);
  if (!tree) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });
  if (!rawDef) return NextResponse.json({ error: "task_not_found" }, { status: 404 });
  // Problem / product pickers validate against the live DB lists.
  const hydrated = await hydrateTaskDef(admin, rawDef);
  // A plan step that uses no product (040): its form has no product picker, so none is
  // required — and none is stored, whatever the request says.
  const noProduct = token.stageId
    ? await stepHidesProduct(admin, { stageId: token.stageId })
    : await stepHidesProduct(admin, { stepId: token.stepId, planStep: !!token.planId });
  const taskDef = noProduct ? { ...hydrated, fields: withoutProduct(hydrated.fields) } : hydrated;

  // Numbers as JSON numbers ("5.0" → 5), so SQL's integer checks agree with validation.
  const formData = normalizeFormData(parsed.data.formData, taskDef.fields);
  if (noProduct) for (const f of hydrated.fields) if (f.type === "product_picker") delete formData[f.field_id];
  // Photo fields (problem reports, treatments, checks) follow the same own-folder rule.
  if (!photoFieldsAreOwn(formData, taskDef.fields, userId)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const submittedAt = new Date();
  const validation = validate({
    tree,
    taskDef,
    qrValue,
    qrScannedAt: new Date(token.qrScannedAt),
    formOpenedAt: new Date(token.formOpenedAt),
    submittedAt,
    gpsLat,
    gpsLong,
    gpsAccuracy,
    formData,
  });

  if (validation.status === "rejected") {
    return NextResponse.json(
      { error: "submission_rejected", ...validation.rejection },
      { status: 422 },
    );
  }

  // A report may name several problems: submit_problem_report saves one report (and one
  // case) per problem in a single transaction (029). Ribbons likewise: one log and one
  // group per colour (041).
  const rpcName = taskDef.task_type === "problem_report" ? "submit_problem_report"
    : taskDef.task_type === "ribbon_tag" ? "submit_ribbon_tags"
    : "submit_task_log";
  const { data: result, error: rpcErr } = await admin.rpc(rpcName, {
    p: {
      tree_id: token.treeId,
      task_def_id: token.taskDefId,
      task_type: taskDef.task_type,
      worker_id: userId,
      submission_id: token.submissionId ?? null,
      case_id: token.caseId ?? null,
      // A care-plan step's id goes in plan_step_id (030); step_id is a problem plan step.
      step_id: token.planId ? null : token.stepId ?? null,
      plan_id: token.planId ?? null,
      plan_step_id: token.planId ? token.stepId ?? null : null,
      // "I did this" on a growth stage (041); set_id only for a group stage.
      stage_id: token.stageId ?? null,
      ...(token.stageId ? { set_id: token.setId ?? null } : {}),
      submitted_at: submittedAt.toISOString(),
      form_opened_at: token.formOpenedAt,
      qr_scanned_at: token.qrScannedAt,
      qr_value: qrValue ?? "", // "" = opened without a scan (task_logs.qr_value is NOT NULL)
      gps_lat: gpsLat,
      gps_long: gpsLong,
      gps_accuracy_m: gpsAccuracy != null ? Math.min(Math.round(gpsAccuracy * 10) / 10, 99999.9) : null,
      gps_delta_meters: validation.gpsDistanceMeters !== null
        ? Math.min(validation.gpsDistanceMeters, 999999.99)
        : null,
      form_data: formData,
      photo_required: token.photoRequired,
      photo_requirement_reason: token.photoRequirementReason,
      photo_audit_selection_seed: token.auditSeed || null,
      photo_url: photoUrl ?? null,
      validation_status: validation.status,
      validation_flags: validation.flags,
      notes_text: notesText ?? null,
    },
  });

  if (rpcErr || !result) {
    console.error(`${rpcName} failed:`, rpcErr);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (result.error) {
    return NextResponse.json(result, { status: RPC_ERROR_STATUS[result.error] ?? 422 });
  }

  return NextResponse.json({
    logId: result.log_id,
    validationStatus: result.validation_status,
    validationFlags: result.validation_flags,
    caseId: result.case_id ?? null,
    /** Ribbons (041): the groups created, in farm order. */
    setIds: Array.isArray(result.set_ids) ? result.set_ids : result.set_id ? [result.set_id] : [],
    /** Problems this report was added to, because they were already open on the tree (035). */
    mergedProblems: Array.isArray(result.merged_types) ? result.merged_types
      : result.merged ? [formData.problem_type].flat().filter(Boolean) : [],
  });
}
